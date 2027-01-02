import { describe, expect, it } from "vitest";
import { recurringMembershipPayment } from "./fixtures";
import { parseMembershipPayment, type MembershipPayment } from "./membership";
import type { PaymentResult } from "./payments";
import {
  checkZeffyId,
  closedMessage,
  formatAmount,
  fullName,
  isReviewIntent,
  parseReviewTarget,
  processedMessage,
  suggestedLevel,
  welcomeFailedMessage,
} from "./review-state";

const PAYMENT_ID = "6f1f8d0e-3c1a-4c55-9d0b-2a4f6c7e8a90";
const FLAGGED_AT = "2026-11-29T23:41:07.123456+00:00";

const form = (fields: Record<string, string>) => new Map(Object.entries(fields));

const payment = (() => {
  const parsed = parseMembershipPayment(recurringMembershipPayment);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.payment;
})();

describe("formatAmount", () => {
  it("shows dollars and cents", () => {
    expect(formatAmount(3500, "usd")).toBe("$35.00");
    expect(formatAmount(1999, "USD")).toBe("$19.99");
    expect(formatAmount(0, "usd")).toBe("$0.00");
  });

  it("names a currency it can't format by its code", () => {
    expect(formatAmount(1234, "zzzz")).toBe("12.34 ZZZZ");
  });
});

describe("fullName", () => {
  it("joins the names it has", () => {
    expect(fullName(" Pat ", "Doe")).toBe("Pat Doe");
    expect(fullName(null, "Doe")).toBe("Doe");
    expect(fullName("Pat", "  ")).toBe("Pat");
    expect(fullName(null, undefined)).toBeNull();
  });
});

describe("suggestedLevel", () => {
  it("suggests the level a rate is named after, whatever its case", () => {
    expect(suggestedLevel("Artist")).toBe("artist");
    expect(suggestedLevel(" sponsor ")).toBe("sponsor");
    expect(suggestedLevel("INDIVIDUAL")).toBe("individual");
  });

  it("suggests nothing for any other name", () => {
    expect(suggestedLevel("Family")).toBeNull();
    expect(suggestedLevel("Artist membership")).toBeNull();
    expect(suggestedLevel(null)).toBeNull();
    expect(suggestedLevel("")).toBeNull();
  });
});

describe("parseReviewTarget", () => {
  it("reads the payment and the flag the list showed", () => {
    expect(parseReviewTarget(form({ paymentId: PAYMENT_ID, flaggedAt: FLAGGED_AT }))).toEqual({
      paymentId: PAYMENT_ID,
      flaggedAt: FLAGGED_AT,
    });
  });

  it("refuses what the list never sends", () => {
    expect(parseReviewTarget(form({ paymentId: "1", flaggedAt: FLAGGED_AT }))).toBeNull();
    expect(parseReviewTarget(form({ paymentId: PAYMENT_ID, flaggedAt: "yesterday" }))).toBeNull();
    expect(parseReviewTarget(form({ paymentId: PAYMENT_ID, flaggedAt: "" }))).toBeNull();
    expect(
      parseReviewTarget(
        form({ paymentId: PAYMENT_ID, flaggedAt: `${FLAGGED_AT}${" ".repeat(60)}` }),
      ),
    ).toBeNull();
    expect(parseReviewTarget(form({ flaggedAt: FLAGGED_AT }))).toBeNull();
  });
});

describe("isReviewIntent", () => {
  it("knows the list's four buttons", () => {
    for (const intent of ["resolve", "dismiss", "process", "map"]) {
      expect(isReviewIntent(intent)).toBe(true);
    }
    expect(isReviewIntent("reprocessed")).toBe(false);
    expect(isReviewIntent(null)).toBe(false);
  });
});

describe("checkZeffyId", () => {
  it("trims an id and keeps it within the table's limit", () => {
    expect(checkZeffyId("  rate-1 ")).toBe("rate-1");
    expect(checkZeffyId("r".repeat(64))).toBe("r".repeat(64));
    expect(checkZeffyId("r".repeat(65))).toBeNull();
    expect(checkZeffyId("   ")).toBeNull();
    expect(checkZeffyId(undefined)).toBeNull();
  });
});

describe("closedMessage", () => {
  it("says how the flag was closed", () => {
    expect(closedMessage("resolved", "$35.00")).toBe(
      "Marked resolved: the $35.00 payment is off the list.",
    );
    expect(closedMessage("dismissed", "$35.00")).toBe(
      "Dismissed: the $35.00 payment is off the list.",
    );
  });
});

describe("processedMessage", () => {
  const applied = (changes: Partial<Extract<PaymentResult, { created: boolean }>> = {}) =>
    processedMessage(payment, {
      outcome: "applied",
      profileId: "p",
      expiresAt: "2027-11-15T15:30:00+00:00",
      created: false,
      welcomeSent: false,
      ...changes,
    });

  it("says whose payment was applied and until when", () => {
    expect(applied()).toEqual({
      status: "done",
      message: "Applied Jesse Carter's payment. The membership runs until November 15, 2027.",
    });
  });

  it("says when it made an account and sent the welcome email", () => {
    expect(applied({ created: true, welcomeSent: true }).message).toBe(
      "Applied Jesse Carter's payment. The membership runs until November 15, 2027. The website made an account for their email address and emailed them a welcome with a sign-in link.",
    );
    expect(applied({ created: true }).message).toMatch(
      /2027\. The website made an account for their email address\.$/,
    );
    expect(applied({ welcomeSent: true }).message).toMatch(
      /2027\. We emailed them a welcome with a sign-in link\.$/,
    );
  });

  it("names a buyer without a name as the buyer", () => {
    const nameless: MembershipPayment = {
      ...payment,
      buyer: { ...payment.buyer, first_name: null, last_name: " " },
    };
    expect(
      processedMessage(nameless, {
        outcome: "applied",
        profileId: "p",
        expiresAt: null,
        created: false,
        welcomeSent: false,
      }).message,
    ).toBe("Applied the buyer's payment.");
  });

  it("names the member a staff member applied it to, as the list shows them", () => {
    const pat = { id: "p", name: "Pat Doe", email: "pat.new@example.com" };
    const toPat = (changes: Partial<Extract<PaymentResult, { created: boolean }>> = {}) =>
      processedMessage(
        payment,
        {
          outcome: "applied",
          profileId: "p",
          expiresAt: "2027-11-15T15:30:00+00:00",
          created: false,
          welcomeSent: false,
          ...changes,
        },
        pat,
      );
    expect(toPat()).toEqual({
      status: "done",
      message:
        "Applied Jesse Carter's payment to the membership of Pat Doe (pat.new@example.com). The membership runs until November 15, 2027.",
    });
    expect(toPat({ welcomeSent: true }).message).toBe(
      "Applied Jesse Carter's payment to the membership of Pat Doe (pat.new@example.com). The membership runs until November 15, 2027. We emailed them a welcome with a sign-in link.",
    );
    expect(
      processedMessage(
        payment,
        {
          outcome: "applied",
          profileId: "p",
          expiresAt: null,
          created: false,
          welcomeSent: false,
        },
        { ...pat, name: null },
      ).message,
    ).toBe(
      "Applied Jesse Carter's payment to the membership of the member who signs in with pat.new@example.com.",
    );
    // Only the member it went to.
    expect(toPat({ profileId: "someone-else" }).message).toBe(
      "Applied Jesse Carter's payment. The membership runs until November 15, 2027.",
    );
  });

  it("says why a payment applied to a member wasn't, once someone else signs in with its address", () => {
    expect(processedMessage(payment, { outcome: "address_taken" })).toEqual({
      status: "error",
      message:
        "Jesse Carter's payment wasn't applied: another member signs in with the email address it was paid with now, so it may be theirs. It stays on the list. Ask the website's technical contact.",
    });
    const nameless: MembershipPayment = {
      ...payment,
      buyer: { ...payment.buyer, first_name: " ", last_name: null },
    };
    expect(processedMessage(nameless, { outcome: "address_taken" }).message).toMatch(
      /^The buyer's payment wasn't applied: /,
    );
  });

  it("explains a payment that still can't be applied", () => {
    expect(
      processedMessage(payment, {
        outcome: "already_flagged",
        reason: "unmapped_rate",
        profileId: null,
      }),
    ).toEqual({
      status: "error",
      message:
        "It still can't be applied: its rate isn't in the level mapping. An administrator adds it first.",
    });
    expect(
      processedMessage(payment, { outcome: "flagged", reason: "unmatched", profileId: null })
        .message,
    ).toBe("It still can't be applied (no single member to match), so it stays on the list.");
  });

  it("says when the payment was a check or cash payment waiting for Zeffy, linked to it", () => {
    expect(
      processedMessage(payment, {
        outcome: "linked",
        profileId: "p",
        expiresAt: "2028-06-01T15:00:00+00:00",
        created: false,
        welcomeSent: false,
      }),
    ).toEqual({
      status: "done",
      message:
        "That payment is the check or cash payment recorded on the member's page that wasn't in Zeffy yet: the website has marked it as in Zeffy, without extending the membership a second time. The membership runs until June 1, 2028.",
    });
  });

  it("says when there was nothing to apply", () => {
    expect(
      processedMessage(payment, {
        outcome: "already_applied",
        profileId: "p",
        expiresAt: null,
        created: false,
        welcomeSent: false,
      }),
    ).toEqual({ status: "done", message: "That payment was already applied. Nothing changed." });
    expect(processedMessage(payment, { outcome: "ignored", why: "applied before" }).message).toBe(
      "That payment was applied before. Nothing changed.",
    );
    expect(processedMessage(payment, { outcome: "ignored", why: "not paid" }).message).toBe(
      "Zeffy's details say it isn't a paid membership payment, so there's nothing to apply.",
    );
  });
});

describe("welcomeFailedMessage", () => {
  it("names the address the welcome email was for: the one the new member signs in with", () => {
    expect(welcomeFailedMessage("pat.new@example.com")).toBe(
      "The payment is applied, but the welcome email to pat.new@example.com didn't go out. The new member can still sign in from the website's sign-in page, with that email address.",
    );
  });
});
