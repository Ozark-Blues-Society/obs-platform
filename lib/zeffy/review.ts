import "server-only";
import { getRoles } from "@/lib/auth/user";
import { isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import { decidePayment, parseMembershipPayment, type MembershipPayment } from "./membership";
import type { ReviewReason } from "./payments";
import {
  REASON_LABELS,
  formatAmount,
  fullName,
  type FlaggedPayment,
  type LevelMapping,
  type ZeffyRate,
} from "./review-state";

// Reads for the admin review list of Zeffy membership payments and the level mapping editor
// (app/admin/payments; backlog M-5, decision 0007) and their Server Functions. Not a Server Function
// file: anyone can call those, so keep this one free of "use server".
//
// Everything is read as the signed-in staff member. Row level security lets administrators and
// membership managers read every payment and profile, and only administrators read the level
// mapping (supabase/migrations/20261129223846_zeffy_payments.sql,
// 20261127231530_zeffy_level_mappings.sql).

/** What the signed-in member `userId` may do here: review payments, and change the mapping. */
export async function reviewAccess(
  userId: string,
): Promise<{ reviewsPayments: boolean; editsMapping: boolean }> {
  const roles = await getRoles(userId);
  const admin = roles.includes("admin");
  return { reviewsPayments: admin || roles.includes("membership_manager"), editsMapping: admin };
}

/** The payment's one membership rate, or null when it has none or several. */
export function membershipRate(payment: MembershipPayment): ZeffyRate | null {
  const items = payment.items.filter((item) => item.type === "ticket" && item.rate_id);
  if (items.length !== 1) return null;
  const [item] = items;
  return {
    campaignId: payment.campaign_id,
    rateId: item.rate_id as string,
    title: item.rate_title,
  };
}

const isReviewReason = (value: unknown): value is ReviewReason =>
  Object.keys(REASON_LABELS).includes(value as string);

const httpsOrNull = (url: string | null | undefined): string | null => {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
};

/**
 * What happened to a flagged payment, whether processing it again could apply it, and whether that
 * applies it to the member the flag names (`hasMember`).
 */
function describe(
  reason: ReviewReason,
  payment: MembershipPayment | null,
  applied: boolean,
  hasMember: boolean,
): { detail: string; canProcessAgain: boolean; appliesToMember: boolean } {
  const membership = applied
    ? "The membership it paid for still stands: the website never ends one by itself."
    : "It never changed a membership.";
  switch (reason) {
    case "unmapped_rate": {
      const title = payment ? membershipRate(payment)?.title : null;
      return {
        detail: `Its rate${title ? ` (“${title}”)` : ""} isn't in the level mapping, so no membership changed.`,
        canProcessAgain: payment !== null,
        appliesToMember: false,
      };
    }
    case "unmatched": {
      const decision = payment ? decidePayment(payment) : null;
      // It would apply now, so the buyer's email matched no single member.
      if (decision?.action === "apply") {
        // Such a flag names a member only when the buyer paid with an address that member signed
        // in with before (recordMembershipPayment in payments.ts flags it so, and makes no
        // account). Processing it again, once a person has checked, applies it to them.
        if (hasMember) {
          return {
            detail:
              "The buyer paid with an email address the member below used to sign in with, before they changed it, so the website made no account for it. No membership changed. If the payment is theirs (a renewal that Zeffy still sends under their old address, say), apply it to their membership.",
            canProcessAgain: true,
            appliesToMember: true,
          };
        }
        // Otherwise two accounts share the address, more than one member signed in with it before,
        // or Supabase Auth refused to make an account for it (AddressRefusedError in payments.ts).
        // Processing it again helps only once the accounts are sorted out.
        return {
          detail:
            "The buyer's email address doesn't match exactly one member account: more than one account has it (or used to sign in with it), or it's an address the website can't make an account with (one with an accent, quotes or a dot at the end). No membership changed.",
          canProcessAgain: true,
          appliesToMember: false,
        };
      }
      return {
        detail: `${decision?.action === "flag" ? decision.detail : "It can't be matched to one member."} No membership changed.`,
        canProcessAgain: false,
        appliesToMember: false,
      };
    }
    case "refunded":
      return {
        detail: `Refunded in full in Zeffy. ${membership}`,
        canProcessAgain: false,
        appliesToMember: false,
      };
    case "dispute_lost":
      return {
        detail: `The buyer disputed the payment with their bank, and the dispute was lost. ${membership}`,
        canProcessAgain: false,
        appliesToMember: false,
      };
    case "deleted":
      return {
        detail: `Deleted in Zeffy (only payments recorded by hand or imported can be). ${membership}`,
        canProcessAgain: false,
        appliesToMember: false,
      };
  }
}

/** A payments row as the review list reads it, with the member's profile embedded. */
export type FlaggedPaymentRow = {
  id: string;
  review_reason: unknown;
  flagged_at: string;
  zeffy_payment_id: string | null;
  amount_cents: number;
  currency: string;
  paid_at: string;
  period_end: string | null;
  zeffy_details: unknown;
  member: { first_name: string | null; last_name: string | null; email: string } | null;
};

/** The review list's view of a payments row; null for a row with no reason it knows. */
export function flaggedPayment(row: FlaggedPaymentRow): FlaggedPayment | null {
  if (!isReviewReason(row.review_reason)) return null;
  const parsed = parseMembershipPayment(row.zeffy_details);
  const payment = parsed.ok ? parsed.payment : null;
  return {
    id: row.id,
    flaggedAt: row.flagged_at,
    reason: row.review_reason,
    zeffyPaymentId: row.zeffy_payment_id,
    amount: formatAmount(row.amount_cents, row.currency),
    paidAt: row.paid_at,
    buyer: {
      name: fullName(payment?.buyer.first_name, payment?.buyer.last_name),
      email: payment?.buyer.email?.trim() || null,
    },
    rate: payment ? membershipRate(payment) : null,
    member: row.member && {
      name: fullName(row.member.first_name, row.member.last_name),
      email: row.member.email,
    },
    receiptUrl: httpsOrNull(payment?.receipt_url),
    ...describe(row.review_reason, payment, row.period_end !== null, row.member !== null),
  };
}

/**
 * The payments waiting for review (flagged, not yet closed), oldest flag first. Call it only for
 * an administrator or a membership manager (reviewAccess). Throws if they can't be read.
 */
export async function listFlaggedPayments(): Promise<FlaggedPayment[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payments")
    .select(
      "id, review_reason, flagged_at, zeffy_payment_id, amount_cents, currency, paid_at, period_end, zeffy_details, member:profiles!payments_profile_id_fkey(first_name, last_name, email)",
    )
    .not("review_reason", "is", null)
    .is("reviewed_at", null)
    .order("flagged_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw new Error(`Reading the flagged payments failed: ${error.code} ${error.message}`);
  // Each payment has one member, so PostgREST embeds an object; without generated database types,
  // supabase-js types it as a list.
  return ((data ?? []) as unknown as FlaggedPaymentRow[])
    .map(flaggedPayment)
    .filter((payment): payment is FlaggedPayment => payment !== null);
}

/**
 * The level mapping, by campaign then rate. Call it only for an administrator (reviewAccess): row
 * level security shows nobody else a row. Throws if it can't be read.
 */
export async function listLevelMappings(): Promise<LevelMapping[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("zeffy_level_mappings")
    .select("campaign_id, rate_id, level")
    .order("campaign_id", { ascending: true })
    .order("rate_id", { ascending: true });
  if (error) throw new Error(`Reading the level mapping failed: ${error.code} ${error.message}`);
  return ((data ?? []) as { campaign_id: string; rate_id: string; level: unknown }[]).flatMap(
    (row) =>
      isMembershipLevel(row.level)
        ? [{ campaignId: row.campaign_id, rateId: row.rate_id, level: row.level }]
        : [],
  );
}
