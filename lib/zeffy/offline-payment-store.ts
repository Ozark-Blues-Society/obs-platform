// Check and cash payments' data in Supabase (supabase/migrations/20261130073500_offline_payments.sql),
// through a client with the service role (lib/supabase/admin.ts): the functions are for server
// code only, after the members screen's role check or in the daily job.
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMembershipLevel } from "@/lib/members/access";
import type { OfflinePaymentStore, RecordResult, StoredOfflinePayment } from "./offline-payments";

function failure(what: string, error: { code?: string; message: string }): Error {
  return new Error(`${what}: ${error.code ? `${error.code} ` : ""}${error.message}`);
}

const stringOrNull = (value: unknown) => (typeof value === "string" ? value : null);

/** The longest reason payments.zeffy_error keeps. */
const REASON_LENGTH = 200;

export function createOfflinePaymentStore(supabase: SupabaseClient): OfflinePaymentStore {
  return {
    async member(profileId) {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, email, first_name, last_name, expires_at")
        .eq("id", profileId)
        .maybeSingle();
      if (error) throw failure(`Reading profile ${profileId}`, error);
      const row = data as Record<string, unknown> | null;
      if (!row || typeof row.id !== "string" || typeof row.email !== "string") return null;
      return {
        id: row.id,
        email: row.email,
        firstName: stringOrNull(row.first_name),
        lastName: stringOrNull(row.last_name),
        expiresAt: stringOrNull(row.expires_at),
      };
    },

    async record(payment) {
      const { data, error } = await supabase.rpc("record_offline_payment", {
        p_request_id: payment.requestId,
        p_profile_id: payment.profileId,
        p_kind: payment.kind,
        p_level: payment.level,
        p_amount_cents: payment.amountCents,
        p_paid_at: payment.paidAt.toISOString(),
        p_expires_at_was: payment.expiresAtWas,
        p_period_end: payment.periodEnd.toISOString(),
        p_recorded_by: payment.recordedBy,
      });
      if (error) throw failure(`record_offline_payment for profile ${payment.profileId}`, error);
      const row = (data as Record<string, unknown>[] | null)?.[0];
      const outcome = row?.outcome;
      if (outcome !== "recorded" && outcome !== "already_recorded" && outcome !== "stale") {
        throw new Error(`record_offline_payment answered ${String(outcome)}`);
      }
      return {
        outcome,
        paymentId: stringOrNull(row?.payment_id),
        expiresAt: stringOrNull(row?.expires_at),
      } satisfies RecordResult;
    },

    async claimWrite(paymentId, at, leaseSeconds) {
      // One UPDATE takes it, as claimWelcome takes a welcome email (lib/zeffy/payment-store.ts): of
      // two tries at once, the second waits for the first's row lock, then finds the claim fresh
      // and takes nothing. A claim older than the lease has run out (that try stopped halfway).
      const ranOut = new Date(at.getTime() - leaseSeconds * 1000).toISOString();
      const { data, error } = await supabase
        .from("payments")
        .update({ zeffy_write_claimed_at: at.toISOString() })
        .eq("id", paymentId)
        .in("kind", ["check", "cash"])
        .eq("in_zeffy", false)
        .or(`zeffy_write_claimed_at.is.null,zeffy_write_claimed_at.lt."${ranOut}"`)
        .select("id");
      if (error) throw failure(`Taking the Zeffy write of payment ${paymentId}`, error);
      return ((data as unknown[] | null) ?? []).length > 0;
    },

    async payment(id) {
      const { data, error } = await supabase
        .from("payments")
        .select(
          "id, kind, profile_id, level, paid_at, created_at, in_zeffy, zeffy_payment_id, zeffy_error",
        )
        .eq("id", id)
        .in("kind", ["check", "cash"])
        .maybeSingle();
      if (error) throw failure(`Reading payment ${id}`, error);
      const row = data as Record<string, unknown> | null;
      if (!row) return null;
      return {
        id: String(row.id),
        kind: row.kind === "cash" ? "cash" : "check",
        profileId: stringOrNull(row.profile_id),
        level: isMembershipLevel(row.level) ? row.level : null,
        paidAt: String(row.paid_at),
        createdAt: String(row.created_at),
        inZeffy: row.in_zeffy === true,
        zeffyPaymentId: stringOrNull(row.zeffy_payment_id),
        zeffyError: stringOrNull(row.zeffy_error),
      } satisfies StoredOfflinePayment;
    },

    async ratesFor(level) {
      const { data, error } = await supabase
        .from("zeffy_level_mappings")
        .select("campaign_id, rate_id")
        .eq("level", level)
        .order("campaign_id")
        .order("rate_id");
      if (error) throw failure("Reading the level mapping", error);
      return ((data ?? []) as { campaign_id: string; rate_id: string }[]).map((row) => ({
        campaignId: row.campaign_id,
        rateId: row.rate_id,
      }));
    },

    async isRecorded(zeffyPaymentId) {
      const { data, error } = await supabase
        .from("payments")
        .select("id")
        .eq("zeffy_payment_id", zeffyPaymentId)
        .maybeSingle();
      if (error) throw failure(`Looking for Zeffy payment ${zeffyPaymentId}`, error);
      return data !== null;
    },

    async handRecordedOnReview(profileId, level) {
      // A 'zeffy' row with no period_end changed no membership: flag_zeffy_payment put it on the
      // review list. An open flag for its rate or its address is one that processing it again would
      // link to the member's check or cash payment at its level (apply_zeffy_payment).
      const { data, error } = await supabase
        .from("payments")
        .select("id")
        .eq("profile_id", profileId)
        .eq("kind", "zeffy")
        .is("period_end", null)
        .in("review_reason", ["unmapped_rate", "unmatched"])
        .is("reviewed_at", null)
        .eq("zeffy_details->>type", "manual")
        .or(`level.is.null,level.eq.${level}`)
        .limit(1);
      if (error) throw failure(`Reading the review list for profile ${profileId}`, error);
      return ((data as unknown[] | null) ?? []).length > 0;
    },

    async inZeffy(paymentId, zeffyPaymentId, details) {
      const { data, error } = await supabase.rpc("record_offline_payment_in_zeffy", {
        p_payment_id: paymentId,
        p_zeffy_payment_id: zeffyPaymentId,
        p_zeffy_details: details,
      });
      if (error) throw failure(`record_offline_payment_in_zeffy for payment ${paymentId}`, error);
      if (data !== "recorded" && data !== "already_recorded" && data !== "conflict") {
        throw new Error(`record_offline_payment_in_zeffy answered ${String(data)}`);
      }
      return data;
    },

    async notInZeffy(paymentId, reason) {
      // Only while it isn't in Zeffy: the webhook may have linked it meanwhile.
      const { error } = await supabase
        .from("payments")
        .update({ zeffy_error: reason.slice(0, REASON_LENGTH) })
        .eq("id", paymentId)
        .eq("in_zeffy", false);
      if (error) throw failure(`Recording why payment ${paymentId} isn't in Zeffy`, error);
    },
  };
}
