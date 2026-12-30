// What a Zeffy payment does to a membership (backlog M-5, decision 0007; docs/spec/architecture.md,
// "Zeffy → Supabase"). Plain rules with no server code: the webhook and the nightly reconciliation
// put every payment through them, and the tests run them on fixtures.
//
// - Only payments on a membership campaign count (a campaign_category that starts with
//   "membership", whatever the case: lib/zeffy/campaign-category.ts). Donations and tickets are
//   none of this code's business.
// - A payment refunded in full, or whose dispute the Society lost, goes to the admin review list
//   and changes no membership: an administrator or membership manager decides about access.
// - Otherwise only a payment that went through counts (status "succeeded").
// - It buys one membership: one ticket item (Zeffy sells each membership level as a rate of the
//   membership form, a ticketing campaign). A payment with no such item, or with more than one, or
//   without the buyer's email, can't be matched to one member: it goes to the review list too.
// - The rest is for the caller, which has the database: the level comes from the level mapping
//   (zeffy_level_mappings), and the member is found by the buyer's email.
//
// The new expiry (membershipPeriodEnd):
// - a member who renews before their membership ends gets a year on from the current expiry, which
//   keeps their join anniversary (board decisions §3);
// - otherwise a year from the payment;
// - when Zeffy's subscription says its current period ends later (recurring.current_period_end),
//   that end;
// - and there's no grace period (§4): the daily job lapses the membership at that moment.
// A year on is the same date and time on the Society's calendar (Central Time), so a membership
// doesn't end an hour early or late because of daylight saving time; February 29 becomes February
// 28.
import { z } from "zod";
import { societyInstant, societyWallClock } from "@/lib/society-time";
import { isMembershipCategory } from "./campaign-category";
import { directoryQuestionsSchema } from "./directory-question";

/**
 * The fields of a Zeffy payment (lib/zeffy/schemas.ts's paymentSchema) that decide what it does to a
 * membership, and that the admin review list shows. Read leniently, unlike the client's checks
 * against the spec snapshot: a value Zeffy adds to one of its lists later (a new refund status, a
 * new question type) doesn't stop a membership from being recorded. The fields themselves must be
 * there, but for the questions, which are optional. Anything else in the payment, such as the buyer's
 * address, is dropped, so it isn't kept. The questions are read, but not kept (withoutAnswers()).
 */
export const membershipPaymentSchema = z.object({
  id: z.string().min(1).max(64),
  /** Unix seconds. */
  created: z.number(),
  /** Cents. */
  amount: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.string(),
  /** online, manual (recorded by hand) or imported. */
  type: z.string(),
  /** none, partial or full. */
  refund_status: z.string(),
  dispute: z.object({ status: z.string() }).nullable(),
  buyer: z.object({
    email: z.string().nullable(),
    first_name: z.string().nullable(),
    last_name: z.string().nullable(),
  }),
  campaign_id: z.string(),
  campaign_category: z.string(),
  items: z.array(
    z.object({
      type: z.string(),
      rate_id: z.string().nullable(),
      rate_title: z.string().nullable(),
      /** Asked for each membership: only what's about the Artist Directory. */
      questions: directoryQuestionsSchema,
    }),
  ),
  /** Asked of the buyer: only what's about the Artist Directory. */
  buyer_questions: directoryQuestionsSchema,
  /** Zeffy's receipt for the payment. */
  receipt_url: z.string().nullable(),
  recurring: z
    .object({
      is_recurring: z.boolean(),
      status: z.string(),
      /** The same on every payment of one subscription (record_artist_directory_answer()). */
      subscription_id: z.string().nullish().catch(null),
      /** Unix seconds. */
      current_period_end: z.number().nullable(),
    })
    .nullable(),
});

export type MembershipPayment = z.infer<typeof membershipPaymentSchema>;

export type ParsedPayment =
  | { ok: true; payment: MembershipPayment }
  /** `problem` names the fields that are missing or of the wrong type, never their values. */
  | { ok: false; id: string | null; problem: string };

/** A payment as Zeffy sent it (in a webhook event or an API answer), read for its membership. */
export function parseMembershipPayment(value: unknown): ParsedPayment {
  const result = membershipPaymentSchema.safeParse(value);
  if (result.success) return { ok: true, payment: result.data };
  const id = (value as { id?: unknown } | null)?.id;
  const problem = result.error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join(".") || "the payment"}: ${issue.message}`)
    .join("; ");
  return { ok: false, id: typeof id === "string" && id !== "" ? id.slice(0, 64) : null, problem };
}

/** Why a payment goes to the admin review list without changing a membership. */
export type FlagReason = "refunded" | "dispute_lost" | "unmatched";

export type PaymentDecision =
  /** Nothing to do with memberships, or not paid (yet). */
  | { action: "ignore"; why: "not a membership" | "not paid" }
  /** On the review list, with a few words for the people who look at it. */
  | { action: "flag"; reason: FlagReason; detail: string }
  /** It can be applied once the caller finds the level and the member. */
  | { action: "apply"; campaignId: string; rateId: string; email: string };

/** The membership items: tickets on the membership form, each for one rate. */
function membershipItems(payment: MembershipPayment) {
  return payment.items.filter((item) => item.type === "ticket" && item.rate_id);
}

/** What this payment can do to a membership, from the payment alone. */
export function decidePayment(payment: MembershipPayment): PaymentDecision {
  if (!isMembershipCategory(payment.campaign_category)) {
    return { action: "ignore", why: "not a membership" };
  }
  if (payment.refund_status === "full") {
    return { action: "flag", reason: "refunded", detail: "Refunded in full in Zeffy." };
  }
  if (payment.dispute?.status === "lost") {
    return {
      action: "flag",
      reason: "dispute_lost",
      detail: "The buyer disputed the payment with their bank, and the dispute was lost.",
    };
  }
  if (payment.status !== "succeeded") return { action: "ignore", why: "not paid" };

  const items = membershipItems(payment);
  if (items.length !== 1) {
    return {
      action: "flag",
      reason: "unmatched",
      detail:
        items.length === 0
          ? "The payment has no membership level on it."
          : `The payment is for ${items.length} memberships, so it can't be matched to one member.`,
    };
  }
  const email = payment.buyer.email?.trim() ?? "";
  if (email === "") {
    return {
      action: "flag",
      reason: "unmatched",
      detail: "The payment has no buyer email to match a member by.",
    };
  }
  return {
    action: "apply",
    campaignId: payment.campaign_id,
    rateId: items[0].rate_id as string,
    email,
  };
}

/** When the payment was made. */
export function paidAt(payment: MembershipPayment): Date {
  return new Date(payment.created * 1000);
}

/**
 * Whether the membership renews by itself: the payment still stands as paid and its subscription
 * is active. When a member cancels their renewal in Zeffy, Zeffy marks every payment of the
 * subscription Stopped, in the payment's status or its subscription's.
 */
export function autoRenews(payment: MembershipPayment): boolean {
  return (
    payment.status === "succeeded" &&
    payment.recurring?.is_recurring === true &&
    payment.recurring.status.toLowerCase() === "active"
  );
}

/** The end of Zeffy's current subscription period, if the payment has one. */
export function currentPeriodEnd(payment: MembershipPayment): Date | null {
  const end = payment.recurring?.current_period_end;
  return typeof end === "number" ? new Date(end * 1000) : null;
}

const MINUTE_MS = 60_000;

/**
 * The same date and time a year after `instant`, on the Society's calendar. February 29 becomes
 * February 28. Seconds and milliseconds are kept.
 */
export function oneYearAfter(instant: Date): Date {
  const time = instant.getTime();
  const withinMinute = ((time % MINUTE_MS) + MINUTE_MS) % MINUTE_MS;
  const clock = societyWallClock(new Date(time - withinMinute));
  const leapDay = clock.month === 2 && clock.day === 29;
  const next = societyInstant({
    year: clock.year + 1,
    month: clock.month,
    day: leapDay ? 28 : clock.day,
    hour: clock.hour,
    minute: clock.minute,
  });
  return new Date(next.getTime() + withinMinute);
}

export interface PeriodFacts {
  /** The member's expires_at before this payment: null if they've never had a membership. */
  expiresAt: Date | null;
  /** When the payment was made. */
  paidAt: Date;
  /** The end of Zeffy's current subscription period, if the payment has one. */
  currentPeriodEnd: Date | null;
}

/** The member's new expiry after this payment (the rules at the top of this file). */
export function membershipPeriodEnd({ expiresAt, paidAt, currentPeriodEnd }: PeriodFacts): Date {
  const renewingEarly = expiresAt !== null && expiresAt.getTime() > paidAt.getTime();
  const end = oneYearAfter(renewingEarly ? expiresAt : paidAt);
  return currentPeriodEnd !== null && currentPeriodEnd.getTime() > end.getTime()
    ? currentPeriodEnd
    : end;
}
