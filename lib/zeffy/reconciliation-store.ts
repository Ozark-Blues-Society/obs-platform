// The nightly Zeffy reconciliation's records in Supabase (zeffy_reconciliations, and the payments
// and webhook events it looks after), through a client with the service role.
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMembershipLevel } from "@/lib/members/access";
import { MAX_EVENT_ATTEMPTS } from "./payments";
import type { OfflinePayment, ReconciliationStore, RenewalToCheck } from "./reconcile";

function failure(what: string, error: { code?: string; message: string }): Error {
  return new Error(`${what}: ${error.code ? `${error.code} ` : ""}${error.message}`);
}

export function createReconciliationStore(supabase: SupabaseClient): ReconciliationStore {
  return {
    async lastFinishedRun() {
      const { data, error } = await supabase
        .from("zeffy_reconciliations")
        .select("started_at")
        .not("finished_at", "is", null)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw failure("Reading the last reconciliation", error);
      const startedAt = (data as { started_at?: unknown } | null)?.started_at;
      return typeof startedAt === "string" ? new Date(startedAt) : null;
    },

    async startRun(startedAt, createdFrom) {
      const { data, error } = await supabase
        .from("zeffy_reconciliations")
        .insert({ started_at: startedAt.toISOString(), created_from: createdFrom.toISOString() })
        .select("id")
        .single();
      if (error) throw failure("Recording the reconciliation", error);
      return Number((data as { id: unknown }).id);
    },

    async finishRun(id, paymentsSeen) {
      const { error } = await supabase
        .from("zeffy_reconciliations")
        .update({ finished_at: new Date().toISOString(), payments_seen: paymentsSeen })
        .eq("id", id);
      if (error) throw failure("Recording the end of the reconciliation", error);
    },

    async renewalsToCheck(now, until, limit) {
      // supabase/migrations/20261130084000_zeffy_renewal_follow.sql.
      const { data, error } = await supabase.rpc("zeffy_renewals_to_check", {
        p_now: now.toISOString(),
        p_until: until.toISOString(),
        p_limit: limit,
      });
      if (error) throw failure("zeffy_renewals_to_check", error);
      return ((data ?? []) as Record<string, unknown>[]).map((row): RenewalToCheck => {
        if (typeof row.payment_id !== "string" || typeof row.zeffy_payment_id !== "string") {
          throw new Error("zeffy_renewals_to_check returned a row without its payment");
        }
        return {
          paymentId: row.payment_id,
          zeffyPaymentId: row.zeffy_payment_id,
          profileId: String(row.profile_id),
        };
      });
    },

    async renewalChecked(paymentId, at) {
      const { error } = await supabase
        .from("payments")
        .update({ renewal_checked_at: at.toISOString() })
        .eq("id", paymentId);
      if (error) throw failure(`Recording that payment ${paymentId} was read again`, error);
    },

    async notInZeffy() {
      const { data, error } = await supabase
        .from("payments")
        .select("id, kind, profile_id, level, amount_cents, paid_at")
        .in("kind", ["check", "cash"])
        .eq("in_zeffy", false)
        .order("paid_at");
      if (error) throw failure("Finding the payments not in Zeffy yet", error);
      return ((data ?? []) as Record<string, unknown>[]).map((row): OfflinePayment => ({
        id: String(row.id),
        kind: row.kind === "cash" ? "cash" : "check",
        profileId: typeof row.profile_id === "string" ? row.profile_id : null,
        level: isMembershipLevel(row.level) ? row.level : null,
        amountCents: Number(row.amount_cents),
        paidAt: String(row.paid_at),
      }));
    },

    async prune({ events, runs }) {
      const { error: eventsError } = await supabase
        .from("zeffy_events")
        .delete()
        .lt("processed_at", events.toISOString());
      if (eventsError) throw failure("Deleting old Zeffy events", eventsError);
      // An event whose tries ran out is never taken again (claim_zeffy_events), and it holds the
      // buyer's details too.
      const { error: deadError } = await supabase
        .from("zeffy_events")
        .delete()
        .is("processed_at", null)
        .gte("attempts", MAX_EVENT_ATTEMPTS)
        .lt("received_at", events.toISOString());
      if (deadError) throw failure("Deleting old Zeffy events that never processed", deadError);
      const { error: runsError } = await supabase
        .from("zeffy_reconciliations")
        .delete()
        .lt("started_at", runs.toISOString());
      if (runsError) throw failure("Deleting old reconciliations", runsError);
    },
  };
}
