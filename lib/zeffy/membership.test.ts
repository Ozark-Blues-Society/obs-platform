import { describe, expect, it } from "vitest";
import {
  artistMembershipPayment,
  disputedMembershipPayment,
  donationPayment,
  offlineMembershipPayment,
  recurringMembershipPayment,
  refundedMembershipPayment,
  ticketPayment,
} from "./fixtures";
import { MEMBERSHIP_CAMPAIGN_ID, ZEFFY_LEVEL_MAPPING } from "./level-mapping";
import {
  autoRenews,
  currentPeriodEnd,
  decidePayment,
  membershipPeriodEnd,
  oneYearAfter,
  paidAt,
  parseMembershipPayment,
  type MembershipPayment,
} from "./membership";
import type { ZeffyPayment } from "./schemas";

/** A fixture read as the webhook reads it. */
function read(payment: unknown): MembershipPayment {
  const parsed = parseMembershipPayment(payment);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.payment;
}

const membership = read(recurringMembershipPayment);

/** The membership form's Individual rate, which recurringMembershipPayment bought. */
const INDIVIDUAL_RATE = ZEFFY_LEVEL_MAPPING.find(
  (mapping) => mapping.level === "individual",
)!.rateId;

describe("parseMembershipPayment", () => {
  it("reads a payment from the spec snapshot and keeps only the fields it uses", () => {
    expect(membership).toEqual({
      id: recurringMembershipPayment.id,
      created: recurringMembershipPayment.created,
      amount: 3000,
      currency: "usd",
      status: "succeeded",
      type: "online",
      refund_status: "none",
      dispute: null,
      buyer: { email: "jesse.carter@example.com", first_name: "Jesse", last_name: "Carter" },
      campaign_id: MEMBERSHIP_CAMPAIGN_ID,
      campaign_category: "membership",
      items: [{ type: "ticket", rate_id: INDIVIDUAL_RATE, rate_title: "Individual" }],
      receipt_url: "https://example.com/zeffy/receipts/1",
      recurring: {
        is_recurring: true,
        status: "active",
        subscription_id: recurringMembershipPayment.recurring?.subscription_id,
        current_period_end: recurringMembershipPayment.recurring?.current_period_end,
      },
    });
    // The buyer's address and the per-ticket answers aren't kept.
    expect(JSON.stringify(membership)).not.toContain("Example Street");
  });

  it("keeps an Artist's answer about the Artist Directory, and no other answer", () => {
    const asked = artistMembershipPayment.items[0].questions;
    const payment = {
      ...artistMembershipPayment,
      buyer_questions: [{ question: "How did you hear about us?", type: "text", answer: "Radio" }],
    };
    expect(asked.map((each) => each.question).slice(0, 2)).toEqual(["Member name", "Member email"]);
    expect(read(payment).items[0].questions).toEqual([
      { question: asked[2].question, answer: "No, leave me out" },
    ]);
    expect(JSON.stringify(read(payment))).not.toMatch(/Member name|Radio/);
  });

  it("reads a subscription without a usable id: that's only for telling its renewals apart", () => {
    for (const subscription_id of [undefined, null, 42]) {
      const recurring = { ...recurringMembershipPayment.recurring!, subscription_id };
      const payment = read({ ...recurringMembershipPayment, recurring });
      expect(payment.recurring?.subscription_id ?? null).toBeNull();
    }
  });

  it("reads values the snapshot doesn't list, which Zeffy may add later", () => {
    const changed = structuredClone(recurringMembershipPayment) as Record<string, unknown> &
      ZeffyPayment;
    Object.assign(changed, { refund_status: "requested", type: "terminal" });
    // The spec gap from the M-3 review: a membership form's address question.
    (changed.items[0].questions as unknown[]).push({ question: "Address", type: "address" });
    const parsed = parseMembershipPayment(changed);
    expect(parsed.ok).toBe(true);
  });

  it("names the fields that are missing or wrong, never their values", () => {
    const { amount, ...noAmount } = recurringMembershipPayment;
    void amount;
    const parsed = parseMembershipPayment({ ...noAmount, buyer: { email: 42 } });
    expect(parsed).toEqual({
      ok: false,
      id: recurringMembershipPayment.id,
      problem: expect.stringContaining("amount"),
    });
    expect(parsed.ok ? "" : parsed.problem).toContain("buyer.email");
    expect(parsed.ok ? "" : parsed.problem).not.toContain("42");
  });

  it("has no id to give for something that isn't a payment", () => {
    expect(parseMembershipPayment(null)).toMatchObject({ ok: false, id: null });
    expect(parseMembershipPayment({ id: "" })).toMatchObject({ ok: false, id: null });
    expect(parseMembershipPayment("payment")).toMatchObject({ ok: false, id: null });
  });
});

describe("decidePayment", () => {
  it("applies a membership payment: its campaign, rate and buyer's email", () => {
    expect(decidePayment(membership)).toEqual({
      action: "apply",
      campaignId: MEMBERSHIP_CAMPAIGN_ID,
      rateId: INDIVIDUAL_RATE,
      email: "jesse.carter@example.com",
    });
  });

  it("applies one recorded by hand (a check), like an online one", () => {
    expect(decidePayment(read(offlineMembershipPayment))).toMatchObject({ action: "apply" });
  });

  it("applies one whose category starts with membership, whatever its case", () => {
    for (const campaign_category of ["Membership", "MembershipV2"]) {
      expect(decidePayment({ ...membership, campaign_category })).toMatchObject({
        action: "apply",
      });
    }
  });

  it("ignores tickets and donations", () => {
    expect(decidePayment(read(ticketPayment))).toEqual({
      action: "ignore",
      why: "not a membership",
    });
    expect(decidePayment(read(donationPayment))).toEqual({
      action: "ignore",
      why: "not a membership",
    });
  });

  it("flags a payment refunded in full, and one whose dispute was lost", () => {
    expect(decidePayment(read(refundedMembershipPayment))).toMatchObject({
      action: "flag",
      reason: "refunded",
    });
    expect(decidePayment(read(disputedMembershipPayment))).toMatchObject({
      action: "flag",
      reason: "dispute_lost",
    });
  });

  it("flags a refund even when the payment's status says otherwise", () => {
    const refunded = { ...read(refundedMembershipPayment), status: "refunded" };
    expect(decidePayment(refunded)).toMatchObject({ action: "flag", reason: "refunded" });
  });

  it("applies a payment refunded in part, or with a dispute still open or won", () => {
    expect(decidePayment({ ...membership, refund_status: "partial" })).toMatchObject({
      action: "apply",
    });
    for (const status of ["needs_response", "won"]) {
      expect(decidePayment({ ...membership, dispute: { status } })).toMatchObject({
        action: "apply",
      });
    }
  });

  it("ignores a payment that hasn't gone through", () => {
    for (const status of ["pending", "failed"]) {
      expect(decidePayment({ ...membership, status })).toEqual({
        action: "ignore",
        why: "not paid",
      });
    }
  });

  it("flags a payment without the buyer's email as unmatched", () => {
    for (const email of [null, "", "   "]) {
      expect(decidePayment({ ...membership, buyer: { ...membership.buyer, email } })).toEqual({
        action: "flag",
        reason: "unmatched",
        detail: "The payment has no buyer email to match a member by.",
      });
    }
  });

  it("trims the buyer's email", () => {
    const decision = decidePayment({
      ...membership,
      buyer: { ...membership.buyer, email: "  Jesse.Carter@Example.com " },
    });
    expect(decision).toMatchObject({ email: "Jesse.Carter@Example.com" });
  });

  it("flags a payment for two memberships, or for none, as unmatched", () => {
    const ticket = membership.items[0];
    expect(decidePayment({ ...membership, items: [ticket, ticket] })).toEqual({
      action: "flag",
      reason: "unmatched",
      detail: "The payment is for 2 memberships, so it can't be matched to one member.",
    });
    expect(decidePayment({ ...membership, items: [] })).toMatchObject({
      action: "flag",
      reason: "unmatched",
      detail: "The payment has no membership level on it.",
    });
    expect(decidePayment({ ...membership, items: [{ ...ticket, rate_id: null }] })).toMatchObject({
      action: "flag",
      reason: "unmatched",
    });
  });

  it("counts only the ticket: an extra donation on the form doesn't make it two", () => {
    const gift = { type: "additional_donation", rate_id: null, rate_title: null };
    expect(decidePayment({ ...membership, items: [...membership.items, gift] })).toMatchObject({
      action: "apply",
      rateId: INDIVIDUAL_RATE,
    });
  });
});

describe("auto-renew and dates", () => {
  it("auto-renews while the payment's subscription is active", () => {
    expect(autoRenews(membership)).toBe(true);
    expect(autoRenews({ ...membership, recurring: null })).toBe(false);
    const recurring = membership.recurring!;
    expect(autoRenews({ ...membership, recurring: { ...recurring, status: "ACTIVE" } })).toBe(true);
    for (const status of ["canceled", "cancelled", "past_due", "paused"]) {
      expect(autoRenews({ ...membership, recurring: { ...recurring, status } })).toBe(false);
    }
    expect(autoRenews({ ...membership, recurring: { ...recurring, is_recurring: false } })).toBe(
      false,
    );
  });

  it("doesn't auto-renew once the payment no longer stands as paid, whatever its subscription says", () => {
    // Zeffy marks the payments of a renewal the member cancelled Stopped (op-0vy.54).
    for (const status of ["stopped", "Stopped", "refunded", "failed", "pending"]) {
      expect(autoRenews({ ...membership, status })).toBe(false);
    }
  });

  it("reads the payment date and the subscription's period end", () => {
    expect(paidAt(membership)).toEqual(new Date(recurringMembershipPayment.created * 1000));
    expect(currentPeriodEnd(membership)).toEqual(
      new Date(recurringMembershipPayment.recurring!.current_period_end! * 1000),
    );
    expect(currentPeriodEnd({ ...membership, recurring: null })).toBeNull();
    expect(
      currentPeriodEnd({
        ...membership,
        recurring: { ...membership.recurring!, current_period_end: null },
      }),
    ).toBeNull();
  });
});

describe("oneYearAfter", () => {
  it("is the same date and time a year on, seconds and milliseconds included", () => {
    expect(oneYearAfter(new Date("2026-11-29T22:20:51.123Z"))).toEqual(
      new Date("2027-11-29T22:20:51.123Z"),
    );
  });

  it("keeps the time on the Society's clocks across a change of daylight saving time", () => {
    // 00:30 on March 13, 2027 is standard time (CST, UTC-6). On March 13, 2028 daylight saving
    // time has started (March 12), so the same clock time is an hour earlier in UTC.
    expect(oneYearAfter(new Date("2027-03-13T06:30:00Z"))).toEqual(
      new Date("2028-03-13T05:30:00Z"),
    );
    // And the other way: noon on November 2, 2026 is standard time (the clocks went back on
    // November 1), while November 2, 2027 is still daylight time (they go back on November 7).
    expect(oneYearAfter(new Date("2026-11-02T18:00:00Z"))).toEqual(
      new Date("2027-11-02T17:00:00Z"),
    );
  });

  it("makes February 29 February 28", () => {
    // Noon on February 29, 2028, Central Time.
    expect(oneYearAfter(new Date("2028-02-29T18:00:00Z"))).toEqual(
      new Date("2029-02-28T18:00:00Z"),
    );
  });

  it("goes by the Society's date, not UTC's", () => {
    // 11 PM on February 28, 2027 in the Ozarks is already March 1 in UTC.
    expect(oneYearAfter(new Date("2027-03-01T05:00:00Z"))).toEqual(
      new Date("2028-02-29T05:00:00Z"),
    );
  });
});

describe("membershipPeriodEnd", () => {
  const at = (iso: string) => new Date(iso);
  const cases: {
    name: string;
    expiresAt: string | null;
    paidAt: string;
    currentPeriodEnd?: string;
    want: string;
  }[] = [
    {
      name: "a first membership runs a year from the payment",
      expiresAt: null,
      paidAt: "2026-03-14T15:00:00Z",
      want: "2027-03-14T15:00:00Z",
    },
    {
      name: "an early renewal adds a year to the current expiry, keeping the anniversary",
      expiresAt: "2027-03-14T15:00:00Z",
      paidAt: "2027-02-20T19:45:00Z",
      want: "2028-03-14T15:00:00Z",
    },
    {
      name: "a renewal a minute before the end still keeps the anniversary",
      expiresAt: "2027-03-14T15:00:00Z",
      paidAt: "2027-03-14T14:59:00Z",
      want: "2028-03-14T15:00:00Z",
    },
    {
      name: "a renewal after the membership lapsed runs a year from the payment",
      expiresAt: "2027-03-14T15:00:00Z",
      paidAt: "2027-05-01T18:00:00Z",
      want: "2028-05-01T18:00:00Z",
    },
    {
      name: "a renewal at the very moment it ends counts as after",
      expiresAt: "2027-03-14T15:00:00Z",
      paidAt: "2027-03-14T15:00:00Z",
      want: "2028-03-14T15:00:00Z",
    },
    {
      name: "two years paid ahead stack",
      expiresAt: "2028-03-14T15:00:00Z",
      paidAt: "2027-02-20T19:45:00Z",
      want: "2029-03-14T15:00:00Z",
    },
    {
      name: "the subscription's period end wins when it's later",
      expiresAt: "2027-03-14T15:00:00Z",
      paidAt: "2027-03-14T15:00:05Z",
      currentPeriodEnd: "2028-03-20T15:00:00Z",
      want: "2028-03-20T15:00:00Z",
    },
    {
      name: "but not when it's earlier",
      expiresAt: "2027-03-14T15:00:00Z",
      paidAt: "2027-03-14T15:00:05Z",
      currentPeriodEnd: "2028-03-14T15:00:00Z",
      want: "2028-03-14T15:00:05Z",
    },
    {
      name: "an early renewal's anniversary beats a subscription period that ends sooner",
      expiresAt: "2027-06-01T15:00:00Z",
      paidAt: "2027-03-01T15:00:00Z",
      currentPeriodEnd: "2028-03-01T15:00:00Z",
      want: "2028-06-01T15:00:00Z",
    },
  ];

  it.each(cases)("$name", ({ expiresAt, paidAt: paid, currentPeriodEnd: end, want }) => {
    expect(
      membershipPeriodEnd({
        expiresAt: expiresAt === null ? null : at(expiresAt),
        paidAt: at(paid),
        currentPeriodEnd: end === undefined ? null : at(end),
      }),
    ).toEqual(at(want));
  });

  it("gives the auto-renewing fixture its subscription's year", () => {
    expect(
      membershipPeriodEnd({
        expiresAt: null,
        paidAt: paidAt(membership),
        currentPeriodEnd: currentPeriodEnd(membership),
      }),
    ).toEqual(new Date(recurringMembershipPayment.recurring!.current_period_end! * 1000));
  });
});
