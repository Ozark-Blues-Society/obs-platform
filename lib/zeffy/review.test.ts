// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recurringMembershipPayment, refundedMembershipPayment } from "./fixtures";
import { parseMembershipPayment, type MembershipPayment } from "./membership";
import type { FlaggedPaymentRow } from "./review";

// Stand-ins for the signed-in member's roles and their Supabase client. Every query is recorded.
const { db } = vi.hoisted(() => ({
  db: {
    roles: [] as string[],
    rows: [] as unknown[],
    error: null as { code: string; message: string } | null,
    calls: [] as unknown[][],
  },
}));

vi.mock("@/lib/auth/user", () => ({ getRoles: async () => db.roles }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const builder = {
        select: (columns: string) => (db.calls.push([table, "select", columns]), builder),
        not: (...args: unknown[]) => (db.calls.push([table, "not", ...args]), builder),
        is: (...args: unknown[]) => (db.calls.push([table, "is", ...args]), builder),
        order: (...args: unknown[]) => (db.calls.push([table, "order", ...args]), builder),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: db.error ? null : db.rows, error: db.error }).then(resolve),
      };
      return builder;
    },
  }),
}));

const { flaggedPayment, listFlaggedPayments, listLevelMappings, reviewAccess } =
  await import("./review");

const details = (payment: unknown): MembershipPayment => {
  const parsed = parseMembershipPayment(payment);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.payment;
};

const unmapped = details({
  ...recurringMembershipPayment,
  items: [{ ...recurringMembershipPayment.items[0], rate_id: "rate-new", rate_title: "Artist" }],
});

function row(changes: Partial<FlaggedPaymentRow> = {}): FlaggedPaymentRow {
  return {
    id: "6f1f8d0e-3c1a-4c55-9d0b-2a4f6c7e8a90",
    review_reason: "unmapped_rate",
    flagged_at: "2026-11-29T23:41:07.123456+00:00",
    zeffy_payment_id: unmapped.id,
    amount_cents: 3000,
    currency: "usd",
    paid_at: "2026-11-15T15:30:00+00:00",
    period_end: null,
    zeffy_details: unmapped,
    member: null,
    ...changes,
  };
}

beforeEach(() => {
  db.roles = [];
  db.rows = [];
  db.error = null;
  db.calls = [];
});

describe("reviewAccess", () => {
  it("lets administrators review payments and change the mapping", async () => {
    db.roles = ["admin"];
    expect(await reviewAccess("u")).toEqual({ reviewsPayments: true, editsMapping: true });
  });

  it("lets membership managers review payments only", async () => {
    db.roles = ["membership_manager", "editor"];
    expect(await reviewAccess("u")).toEqual({ reviewsPayments: true, editsMapping: false });
  });

  it("lets other staff and members do neither", async () => {
    db.roles = ["moderator", "editor"];
    expect(await reviewAccess("u")).toEqual({ reviewsPayments: false, editsMapping: false });
  });
});

describe("flaggedPayment", () => {
  it("shows an unmapped rate's payment, its buyer and its receipt", () => {
    expect(flaggedPayment(row())).toEqual({
      id: "6f1f8d0e-3c1a-4c55-9d0b-2a4f6c7e8a90",
      flaggedAt: "2026-11-29T23:41:07.123456+00:00",
      reason: "unmapped_rate",
      zeffyPaymentId: unmapped.id,
      amount: "$30.00",
      paidAt: "2026-11-15T15:30:00+00:00",
      buyer: { name: "Jesse Carter", email: "jesse.carter@example.com" },
      rate: { campaignId: unmapped.campaign_id, rateId: "rate-new", title: "Artist" },
      member: null,
      detail: "Its rate (“Artist”) isn't in the level mapping, so no membership changed.",
      receiptUrl: unmapped.receipt_url,
      canProcessAgain: true,
      appliesToMember: false,
    });
  });

  it("names the member a payment is recorded for", () => {
    const member = { first_name: "Jesse", last_name: null, email: "jesse.carter@example.com" };
    expect(flaggedPayment(row({ member }))?.member).toEqual({
      name: "Jesse",
      email: "jesse.carter@example.com",
    });
  });

  it("says whether a refunded or disputed payment changed a membership", () => {
    const refunded = details(refundedMembershipPayment);
    expect(
      flaggedPayment(row({ review_reason: "refunded", zeffy_details: refunded }))?.detail,
    ).toBe("Refunded in full in Zeffy. It never changed a membership.");
    const lost = flaggedPayment(
      row({ review_reason: "dispute_lost", period_end: "2027-11-15T15:30:00+00:00" }),
    );
    expect(lost?.detail).toBe(
      "The buyer disputed the payment with their bank, and the dispute was lost. The membership it paid for still stands: the website never ends one by itself.",
    );
    expect(lost?.canProcessAgain).toBe(false);
    expect(flaggedPayment(row({ review_reason: "deleted" }))?.detail).toMatch(
      /^Deleted in Zeffy \(only payments recorded by hand or imported can be\)\./,
    );
  });

  it("offers to process an unmatched payment again only when an account mix-up may be why", () => {
    // One membership and a buyer email: two accounts share the address (or more than one member
    // signed in with it before), or Supabase Auth refused to make an account for it. The card names
    // each, for a person to tell from the address.
    const either =
      "The buyer's email address doesn't match exactly one member account: more than one account has it (or used to sign in with it), or it's an address the website can't make an account with (one with an accent, quotes or a dot at the end). No membership changed.";
    const shared = flaggedPayment(
      row({ review_reason: "unmatched", zeffy_details: details(recurringMembershipPayment) }),
    );
    expect(shared?.detail).toBe(either);
    expect(shared?.canProcessAgain).toBe(true);
    expect(shared?.appliesToMember).toBe(false);
    const refusedAddress = details({
      ...recurringMembershipPayment,
      buyer: { ...recurringMembershipPayment.buyer, email: "josé.carter@example.com" },
    });
    expect(
      flaggedPayment(row({ review_reason: "unmatched", zeffy_details: refusedAddress })),
    ).toMatchObject({ detail: either, buyer: { email: "josé.carter@example.com" } });

    const twoMemberships = details({
      ...recurringMembershipPayment,
      items: [recurringMembershipPayment.items[0], recurringMembershipPayment.items[0]],
    });
    const two = flaggedPayment(row({ review_reason: "unmatched", zeffy_details: twoMemberships }));
    expect(two?.detail).toBe(
      "The payment is for 2 memberships, so it can't be matched to one member. No membership changed.",
    );
    expect(two?.canProcessAgain).toBe(false);
    expect(two?.rate).toBeNull();

    const noEmail = details({
      ...recurringMembershipPayment,
      buyer: { ...recurringMembershipPayment.buyer, email: null },
    });
    expect(
      flaggedPayment(row({ review_reason: "unmatched", zeffy_details: noEmail })),
    ).toMatchObject({
      detail: "The payment has no buyer email to match a member by. No membership changed.",
      buyer: { email: null },
      canProcessAgain: false,
    });
  });

  it("offers to apply a payment under a member's former address to that member", () => {
    // recordMembershipPayment names a member on an unmatched payment that would apply only when the
    // buyer paid with an address that member signed in with before.
    const member = { first_name: "Jesse", last_name: "Carter", email: "jesse.new@example.com" };
    expect(
      flaggedPayment(
        row({
          review_reason: "unmatched",
          zeffy_details: details(recurringMembershipPayment),
          member,
        }),
      ),
    ).toMatchObject({
      reason: "unmatched",
      buyer: { email: "jesse.carter@example.com" },
      member: { name: "Jesse Carter", email: "jesse.new@example.com" },
      detail:
        "The buyer paid with an email address the member below used to sign in with, before they changed it, so the website made no account for it. No membership changed. If the payment is theirs (a renewal that Zeffy still sends under their old address, say), apply it to their membership.",
      canProcessAgain: true,
      appliesToMember: true,
    });
    // A member on any other flag is just who the payment is recorded for.
    for (const flagged of [
      row({ member }),
      row({ review_reason: "refunded", member }),
      row({
        review_reason: "unmatched",
        zeffy_details: details({
          ...recurringMembershipPayment,
          items: [recurringMembershipPayment.items[0], recurringMembershipPayment.items[0]],
        }),
        member,
      }),
    ]) {
      expect(flaggedPayment(flagged)?.appliesToMember).toBe(false);
    }
  });

  it("links a receipt only at an https address", () => {
    for (const receipt_url of ["http://example.com/r/1", "javascript:alert(1)", "receipt", null]) {
      expect(
        flaggedPayment(row({ zeffy_details: { ...unmapped, receipt_url } }))?.receiptUrl,
      ).toBeNull();
    }
  });

  it("still lists a payment whose details can't be read, but won't process it", () => {
    expect(flaggedPayment(row({ zeffy_details: { id: unmapped.id } }))).toMatchObject({
      buyer: { name: null, email: null },
      rate: null,
      detail: "Its rate isn't in the level mapping, so no membership changed.",
      receiptUrl: null,
      canProcessAgain: false,
    });
  });

  it("leaves out a row with a reason it doesn't know", () => {
    expect(flaggedPayment(row({ review_reason: "lost_in_the_mail" }))).toBeNull();
  });
});

describe("listFlaggedPayments", () => {
  it("reads the open flags, oldest first, with the member embedded by the payment's own link", async () => {
    db.rows = [row(), row({ id: "x", review_reason: "unknown" })];
    const payments = await listFlaggedPayments();
    expect(payments.map((payment) => payment.id)).toEqual([row().id]);
    expect(db.calls).toEqual([
      [
        "payments",
        "select",
        "id, review_reason, flagged_at, zeffy_payment_id, amount_cents, currency, paid_at, period_end, zeffy_details, member:profiles!payments_profile_id_fkey(first_name, last_name, email)",
      ],
      ["payments", "not", "review_reason", "is", null],
      ["payments", "is", "reviewed_at", null],
      ["payments", "order", "flagged_at", { ascending: true }],
      ["payments", "order", "id", { ascending: true }],
    ]);
  });

  it("throws when the payments can't be read", async () => {
    db.error = { code: "42501", message: "permission denied" };
    await expect(listFlaggedPayments()).rejects.toThrow(
      "Reading the flagged payments failed: 42501 permission denied",
    );
  });
});

describe("listLevelMappings", () => {
  it("reads the mapping, leaving out a level it doesn't know", async () => {
    db.rows = [
      { campaign_id: "c", rate_id: "r1", level: "artist" },
      { campaign_id: "c", rate_id: "r2", level: "patron" },
    ];
    expect(await listLevelMappings()).toEqual([{ campaignId: "c", rateId: "r1", level: "artist" }]);
    expect(db.calls[0]).toEqual(["zeffy_level_mappings", "select", "campaign_id, rate_id, level"]);
  });

  it("throws when the mapping can't be read", async () => {
    db.error = { code: "PGRST000", message: "down" };
    await expect(listLevelMappings()).rejects.toThrow("Reading the level mapping failed");
  });
});
