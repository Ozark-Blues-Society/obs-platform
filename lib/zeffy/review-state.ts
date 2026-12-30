// The admin review list of Zeffy membership payments and the level mapping editor (backlog M-5,
// decision 0007): what the screen shows, the checks on what it sends, and the wording. No server
// code, so the screen and the tests can use it; lib/zeffy/review.ts reads the rows. The database
// enforces the same rules (supabase/migrations/20261129223846_zeffy_payments.sql,
// 20261127231530_zeffy_level_mappings.sql).
import { isMembershipLevel } from "@/lib/members/access";
import { formatMembershipDate, levelTitle } from "@/lib/members/membership";
import { formatSocietyDate } from "@/lib/society-time";
import { MEMBERSHIP_LEVELS, type MembershipLevel } from "@/sanity/schemas/options";
import type { MembershipPayment } from "./membership";
import type { PaymentResult, ReviewReason } from "./payments";

/** The review list (app/admin/payments), for administrators and membership managers. */
export const PAYMENT_REVIEW_PATH = "/admin/payments";

/**
 * Zeffy's sign-in page, which opens the Society's Zeffy dashboard. Zeffy has no documented address
 * for one payment's page, so the list links here, with what to search for.
 */
export const ZEFFY_SIGN_IN_URL = "https://www.zeffy.com/login";

export const REASON_LABELS: Record<ReviewReason, string> = {
  unmapped_rate: "Rate not in the level mapping",
  unmatched: "No single member to match",
  refunded: "Refunded in full",
  dispute_lost: "Dispute lost",
  deleted: "Deleted in Zeffy",
};

/** A rate of a Zeffy campaign: the membership form sells each level as one. */
export type ZeffyRate = { campaignId: string; rateId: string; title: string | null };

/** A payment on the review list, as the screen shows it. */
export type FlaggedPayment = {
  /** payments.id. */
  id: string;
  /** payments.flagged_at, exactly as the database sent it: a decision applies to this flag only. */
  flaggedAt: string;
  reason: ReviewReason;
  zeffyPaymentId: string | null;
  /** "$35.00". */
  amount: string;
  /** payments.paid_at (ISO 8601). */
  paidAt: string;
  /** What the buyer typed at Zeffy's checkout. */
  buyer: { name: string | null; email: string | null };
  /** The membership rate it bought, when the payment has exactly one. */
  rate: ZeffyRate | null;
  /** The member it's recorded for, if any. */
  member: { name: string | null; email: string } | null;
  /** What happened, for the people who look at it. */
  detail: string;
  /** Zeffy's receipt for the payment (an https link), or null. */
  receiptUrl: string | null;
  /** Whether processing it again could apply it now (after a mapping or an account was fixed). */
  canProcessAgain: boolean;
  /**
   * Whether processing it again applies it to `member`: the buyer paid with an address that member
   * signed in with before, and a person checks that the payment is theirs.
   */
  appliesToMember: boolean;
};

/** "Pat Doe" from a first and last name, either of which may be missing; null with neither. */
export function fullName(
  first: string | null | undefined,
  last: string | null | undefined,
): string | null {
  const name = [first, last]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
  return name === "" ? null : name;
}

/** "$35.00" for 3500 cents in usd. */
export function formatAmount(cents: number, currency: string): string {
  const code = currency.toUpperCase();
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(
      cents / 100,
    );
  } catch {
    // A currency code Intl doesn't know.
    return `${(cents / 100).toFixed(2)} ${code}`;
  }
}

/**
 * The level a rate's title names, if any: the Society names the membership form's rates after the
 * levels (decision 0020), so "Artist" suggests Artist. Only a suggestion: an administrator chooses.
 */
export function suggestedLevel(rateTitle: string | null): MembershipLevel | null {
  const title = rateTitle?.trim().toLowerCase() ?? "";
  const level = MEMBERSHIP_LEVELS.find((each) => each.title.toLowerCase() === title)?.value;
  return isMembershipLevel(level) ? level : null;
}

/** "Flagged Nov 29, 2026". */
export const flaggedOn = (flaggedAt: string) => `Flagged ${formatSocietyDate(flaggedAt)}`;

// --- What the screen sends ------------------------------------------------------------------------

/** What a decision on the list applies to: a payment, and the flag the list showed on it. */
export type ReviewTarget = { paymentId: string; flaggedAt: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The payment and flag a form names, or null for anything the list never sends. */
export function parseReviewTarget(form: { get(name: string): unknown }): ReviewTarget | null {
  const paymentId = form.get("paymentId");
  const flaggedAt = form.get("flaggedAt");
  if (typeof paymentId !== "string" || !UUID.test(paymentId)) return null;
  if (typeof flaggedAt !== "string" || flaggedAt.length > 64) return null;
  if (!Number.isFinite(Date.parse(flaggedAt))) return null;
  return { paymentId, flaggedAt };
}

/** The list's buttons: close the flag, process the payment again, or map its rate and process it. */
export const REVIEW_INTENTS = ["resolve", "dismiss", "process", "map"] as const;
export type ReviewIntent = (typeof REVIEW_INTENTS)[number];

export const isReviewIntent = (value: unknown): value is ReviewIntent =>
  REVIEW_INTENTS.some((intent) => intent === value);

/** A level mapping row: the level a campaign's rate buys. */
export type LevelMapping = { campaignId: string; rateId: string; level: MembershipLevel };

/** zeffy_level_mappings' limit on both ids. */
export const ZEFFY_ID_MAX_LENGTH = 64;

/** A campaign or rate id as typed, trimmed; null when it's empty or too long. */
export function checkZeffyId(value: unknown): string | null {
  const id = typeof value === "string" ? value.trim() : "";
  return id === "" || id.length > ZEFFY_ID_MAX_LENGTH ? null : id;
}

// --- Outcomes and wording ------------------------------------------------------------------------

export type ReviewState = { status: "idle" } | { status: "done" | "error"; message: string };

export type MappingField = "campaignId" | "rateId" | "level";

export type AddMappingState =
  | { status: "idle" }
  | { status: "added"; message: string }
  | {
      status: "error";
      field: MappingField | null;
      message: string;
      /** What was sent, to fill the form in again. */
      values: { campaignId: string; rateId: string; level: string };
    };

export const REVIEW_MESSAGES = {
  notStaff: "Only administrators and membership managers can review payments.",
  notAdmin: "Only administrators can change the level mapping.",
  unavailable: "That didn't work. Please try again in a few minutes.",
  gone: "That payment isn't on the list any more.",
  closed: "Someone else has already closed that flag.",
  changed:
    "That payment was flagged again while you were looking at it, so nothing was done. Check it again below.",
  deletedInZeffy:
    "Zeffy no longer has that payment (someone deleted it there), so it wasn't applied. It's on the list now as Deleted in Zeffy.",
  levelMissing: "Choose a level.",
  campaignMissing: `Enter the campaign id: up to ${ZEFFY_ID_MAX_LENGTH} characters, from Zeffy.`,
  rateMissing: `Enter the rate id: up to ${ZEFFY_ID_MAX_LENGTH} characters, from Zeffy.`,
  alreadyMapped: "That rate is already in the level mapping. Change its level in the list above.",
  mappingGone: "That rate isn't in the level mapping any more.",
} as const;

export function closedMessage(outcome: "resolved" | "dismissed", amount: string): string {
  return outcome === "resolved"
    ? `Marked resolved: the ${amount} payment is off the list.`
    : `Dismissed: the ${amount} payment is off the list.`;
}

/**
 * The payment is applied, but its welcome email, to `address` (the one the new member signs in
 * with), didn't go out.
 */
export function welcomeFailedMessage(address: string): string {
  return `The payment is applied, but the welcome email to ${address} didn't go out. The new member can still sign in from the website's sign-in page, with that email address.`;
}

/** The member an unmatched flag names, as the list shows them, with their profile id. */
export type FlagMember = { id: string; name: string | null; email: string };

/**
 * What processing a payment again did. `member` is the member the staff member applied it to with
 * Apply to this member (the flag's), named when it's applied to them.
 */
export function processedMessage(
  payment: MembershipPayment,
  result: PaymentResult,
  member: FlagMember | null = null,
): { status: "done" | "error"; message: string } {
  const buyerName = fullName(payment.buyer.first_name, payment.buyer.last_name);
  const buyer = buyerName ?? "the buyer";
  switch (result.outcome) {
    case "applied": {
      // Who the membership went to, when the staff member chose them: the buyer's name is
      // Zeffy's, and may be someone else's.
      let to = "";
      if (member !== null && member.id === result.profileId) {
        to = member.name
          ? ` to the membership of ${member.name} (${member.email})`
          : ` to the membership of the member who signs in with ${member.email}`;
      }
      const until = result.expiresAt
        ? ` The membership runs until ${formatMembershipDate(result.expiresAt)}.`
        : "";
      const account = result.created ? " The website made an account for their email address" : "";
      let after = account ? `${account}.` : "";
      if (result.welcomeSent) {
        after = account
          ? `${account} and emailed them a welcome with a sign-in link.`
          : " We emailed them a welcome with a sign-in link.";
      }
      return { status: "done", message: `Applied ${buyer}'s payment${to}.${until}${after}` };
    }
    case "address_taken":
      return {
        status: "error",
        message: `${buyerName ?? "The buyer"}'s payment wasn't applied: another member signs in with the email address it was paid with now, so it may be theirs. It stays on the list. Ask the website's technical contact.`,
      };
    case "already_applied":
      return { status: "done", message: "That payment was already applied. Nothing changed." };
    case "linked": {
      // Recorded in Zeffy by hand for a check or cash payment the member's page was waiting to
      // write there (apply_zeffy_payment).
      const until = result.expiresAt
        ? ` The membership runs until ${formatMembershipDate(result.expiresAt)}.`
        : "";
      return {
        status: "done",
        message: `That payment is the check or cash payment recorded on the member's page that wasn't in Zeffy yet: the website has marked it as in Zeffy, without extending the membership a second time.${until}`,
      };
    }
    case "flagged":
    case "already_flagged":
      return {
        status: "error",
        message:
          result.reason === "unmapped_rate"
            ? "It still can't be applied: its rate isn't in the level mapping. An administrator adds it first."
            : `It still can't be applied (${REASON_LABELS[result.reason].toLowerCase()}), so it stays on the list.`,
      };
    case "ignored":
      return {
        status: "error",
        message:
          result.why === "applied before"
            ? "That payment was applied before. Nothing changed."
            : "Zeffy's details say it isn't a paid membership payment, so there's nothing to apply.",
      };
  }
}

export function mappedMessage(rate: ZeffyRate, level: MembershipLevel): string {
  return `Added ${rate.title ? `the “${rate.title}” rate` : "the rate"} to the level mapping as ${levelTitle(level)}.`;
}

export function alreadyMappedMessage(level: MembershipLevel): string {
  return `That rate is already in the level mapping, as ${levelTitle(level)}. If that's wrong, change it in the level mapping below, then select Process again.`;
}

export function mappingAddedMessage(rateId: string, level: MembershipLevel): string {
  return `Added rate ${rateId} as ${levelTitle(level)}.`;
}

export function mappingChangedMessage(rateId: string, level: MembershipLevel): string {
  return `Rate ${rateId} now buys ${levelTitle(level)} memberships. Payments applied before keep their level.`;
}

export function mappingRemovedMessage(rateId: string): string {
  return `Removed rate ${rateId} from the level mapping. Its next payments go to the review list.`;
}
