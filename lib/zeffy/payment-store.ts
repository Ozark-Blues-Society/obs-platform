// The Zeffy payments' data in Supabase (supabase/migrations/20261129223846_zeffy_payments.sql),
// through a client with the service role (lib/supabase/admin.ts): the functions and zeffy_events
// are for server code only, and so is making an account for a new member.
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMembershipLevel } from "@/lib/members/access";
import { ACCOUNT_PATH } from "@/lib/site/navigation";
import {
  AddressRefusedError,
  type ApplyResult,
  type FollowedRenewal,
  type FormerMemberRecord,
  type MemberRecord,
  type PaymentStore,
  type StoredEvent,
  type ZeffyEventStore,
} from "./payments";

function failure(what: string, error: { code?: string; message: string }): Error {
  return new Error(`${what}: ${error.code ? `${error.code} ` : ""}${error.message}`);
}

const stringOrNull = (value: unknown) => (typeof value === "string" ? value : null);

/** The longest last_error zeffy_events keeps. */
const ERROR_LENGTH = 1000;

/**
 * Supabase Auth's codes for an address it won't make an account for: validation_failed ("Unable to
 * validate email address: invalid format"; of what createMember sends, Auth checks only the
 * address) and email_address_invalid (domains it doesn't take, such as example and test ones).
 */
const REFUSED_ADDRESS_CODES = new Set(["validation_failed", "email_address_invalid"]);

export function createPaymentStore(supabase: SupabaseClient): PaymentStore {
  return {
    async levelFor(campaignId, rateId) {
      const { data, error } = await supabase
        .from("zeffy_level_mappings")
        .select("level")
        .eq("campaign_id", campaignId)
        .eq("rate_id", rateId)
        .maybeSingle();
      if (error) throw failure("Reading the level mapping", error);
      const level = (data as { level?: unknown } | null)?.level;
      return isMembershipLevel(level) ? level : null;
    },

    async membersWithEmail(email) {
      const { data, error } = await supabase.rpc("members_with_email", { p_email: email });
      if (error) throw failure("members_with_email", error);
      return ((data ?? []) as { id: unknown; expires_at: unknown }[]).map((row): MemberRecord => {
        if (typeof row.id !== "string") throw new Error("members_with_email returned no id");
        return { id: row.id, expiresAt: stringOrNull(row.expires_at) };
      });
    },

    async membersWithFormerEmail(email) {
      // supabase/migrations/20261130184500_members_with_former_email.sql.
      const { data, error } = await supabase.rpc("members_with_former_email", { p_email: email });
      if (error) throw failure("members_with_former_email", error);
      return ((data ?? []) as { id: unknown; expires_at: unknown; email: unknown }[]).map(
        (row): FormerMemberRecord => {
          if (typeof row.id !== "string" || typeof row.email !== "string") {
            throw new Error("members_with_former_email returned no id or email");
          }
          return { id: row.id, expiresAt: stringOrNull(row.expires_at), email: row.email };
        },
      );
    },

    async createMember(email) {
      // The member signs in with this address, by email link: no password, nothing from them.
      // Supabase's sign-up trigger makes the profile.
      const { data, error } = await supabase.auth.admin.createUser({ email, email_confirm: true });
      if (error?.code === "email_exists") return null;
      if (error) {
        // Two runs making the same account at once (payment.created and payment.completed): Auth
        // answers the slower one with "Database error creating new user" (HTTP 500), not
        // email_exists. The account is there by then: the caller reads it again and uses it.
        const { data: members } = await supabase.rpc("members_with_email", { p_email: email });
        if (Array.isArray(members) && members.length > 0) return null;
        // An address Auth refuses (400: accents, quotes or a trailing dot fail its format check).
        // Its message may quote the address, so only the code goes on.
        if (error.code !== undefined && REFUSED_ADDRESS_CODES.has(error.code)) {
          throw new AddressRefusedError(
            `Supabase Auth refused the buyer's address (${error.code})`,
          );
        }
        throw failure("Making the new member's account", error);
      }
      return data.user.id;
    },

    async apply(payment) {
      const { data, error } = await supabase.rpc("apply_zeffy_payment", {
        p_zeffy_payment_id: payment.zeffyPaymentId,
        p_profile_id: payment.profileId,
        p_expires_at_was: payment.expiresAtWas,
        p_period_end: payment.periodEnd.toISOString(),
        p_level: payment.level,
        p_auto_renew: payment.autoRenew,
        p_amount_cents: payment.amountCents,
        p_currency: payment.currency,
        p_paid_at: payment.paidAt.toISOString(),
        p_first_name: payment.firstName,
        p_last_name: payment.lastName,
        p_zeffy_details: payment.details,
        p_reviewed_by: payment.reviewedBy,
      });
      if (error) throw failure(`apply_zeffy_payment for payment ${payment.zeffyPaymentId}`, error);
      const row = (data as Record<string, unknown>[] | null)?.[0];
      const outcome = row?.outcome;
      if (
        outcome !== "applied" &&
        outcome !== "already_applied" &&
        outcome !== "linked" &&
        outcome !== "stale"
      ) {
        throw new Error(`apply_zeffy_payment answered ${String(outcome)}`);
      }
      return {
        outcome,
        paymentId: stringOrNull(row?.payment_id),
        expiresAt: stringOrNull(row?.expires_at),
        welcomeDue: row?.welcome_due === true,
      } satisfies ApplyResult;
    },

    async flag(payment) {
      const { data, error } = await supabase.rpc("flag_zeffy_payment", {
        p_zeffy_payment_id: payment.zeffyPaymentId,
        p_reason: payment.reason,
        p_profile_id: payment.profileId,
        p_level: payment.level,
        p_amount_cents: payment.amountCents,
        p_currency: payment.currency,
        p_paid_at: payment.paidAt.toISOString(),
        p_zeffy_details: payment.details,
      });
      if (error) throw failure(`flag_zeffy_payment for payment ${payment.zeffyPaymentId}`, error);
      const outcome = (data as { outcome?: unknown }[] | null)?.[0]?.outcome;
      if (outcome !== "flagged" && outcome !== "already_flagged" && outcome !== "already_applied") {
        throw new Error(`flag_zeffy_payment answered ${String(outcome)}`);
      }
      return outcome;
    },

    async followRenewal(payment) {
      // supabase/migrations/20261130084000_zeffy_renewal_follow.sql.
      const { data, error } = await supabase.rpc("follow_zeffy_renewal", {
        p_zeffy_payment_id: payment.zeffyPaymentId,
        p_auto_renew: payment.autoRenew,
        p_zeffy_details: payment.details,
      });
      if (error) {
        throw failure(`follow_zeffy_renewal for payment ${payment.zeffyPaymentId}`, error);
      }
      const row = (data as Record<string, unknown>[] | null)?.[0];
      const outcome = row?.outcome;
      if (outcome !== "changed" && outcome !== "unchanged" && outcome !== "not_applied") {
        throw new Error(`follow_zeffy_renewal answered ${String(outcome)}`);
      }
      return { outcome, profileId: stringOrNull(row?.profile_id) } satisfies FollowedRenewal;
    },

    async flagDeleted(zeffyPaymentId) {
      const { data, error } = await supabase
        .from("payments")
        .select("id, review_reason")
        .eq("zeffy_payment_id", zeffyPaymentId)
        .maybeSingle();
      if (error) throw failure(`Reading payment ${zeffyPaymentId}`, error);
      const row = data as { id: string; review_reason: string | null } | null;
      if (row === null) return false;
      if (row.review_reason === "deleted") return true;
      const { error: updateError } = await supabase
        .from("payments")
        .update({
          review_reason: "deleted",
          flagged_at: new Date().toISOString(),
          reviewed_at: null,
          reviewed_by: null,
          review_outcome: null,
        })
        .eq("id", row.id);
      if (updateError) throw failure(`Flagging payment ${zeffyPaymentId} as deleted`, updateError);
      return true;
    },

    async recordDirectoryAnswer(zeffyPaymentId, optedOut) {
      // supabase/migrations/20261230093000_artist_directory_answers.sql.
      const { data, error } = await supabase.rpc("record_artist_directory_answer", {
        p_zeffy_payment_id: zeffyPaymentId,
        p_opted_out: optedOut,
      });
      if (error) {
        throw failure(`record_artist_directory_answer for payment ${zeffyPaymentId}`, error);
      }
      return data === true;
    },

    async claimWelcome(paymentId, at, leaseSeconds) {
      // One UPDATE takes it: of two runs at once, the second waits for the first's row lock, then
      // finds welcome_sent_at set and takes nothing. While welcome_due is still true,
      // welcome_sent_at is when a run took the email; a claim older than the lease has run out (the
      // run stopped halfway), so another run may send the email instead.
      const ranOut = new Date(at.getTime() - leaseSeconds * 1000).toISOString();
      const { data, error } = await supabase
        .from("payments")
        .update({ welcome_sent_at: at.toISOString() })
        .eq("id", paymentId)
        .eq("welcome_due", true)
        .or(`welcome_sent_at.is.null,welcome_sent_at.lt."${ranOut}"`)
        .select("id");
      if (error) throw failure(`Taking the welcome email of payment ${paymentId}`, error);
      return ((data as unknown[] | null) ?? []).length > 0;
    },

    async releaseWelcome(paymentId, claimedAt) {
      const { error } = await supabase
        .from("payments")
        .update({ welcome_sent_at: null })
        .eq("id", paymentId)
        .eq("welcome_due", true)
        .eq("welcome_sent_at", claimedAt.toISOString());
      if (error) throw failure(`Giving back the welcome email of payment ${paymentId}`, error);
    },

    async welcomeSent(paymentId, at) {
      const { error } = await supabase
        .from("payments")
        .update({ welcome_due: false, welcome_sent_at: at.toISOString() })
        .eq("id", paymentId);
      if (error) throw failure(`Recording the welcome email of payment ${paymentId}`, error);
    },
  };
}

export function createZeffyEventStore(supabase: SupabaseClient): ZeffyEventStore {
  return {
    async save(event) {
      // INSERT ... ON CONFLICT DO NOTHING RETURNING id: no row back means it was stored before.
      const { data, error } = await supabase
        .from("zeffy_events")
        .upsert(event, { onConflict: "id", ignoreDuplicates: true })
        .select("id");
      if (error) throw failure("Storing the Zeffy event", error);
      return ((data as unknown[] | null) ?? []).length > 0;
    },

    async claim(limit, leaseSeconds, maxAttempts) {
      const { data, error } = await supabase.rpc("claim_zeffy_events", {
        p_limit: limit,
        p_lease_seconds: leaseSeconds,
        p_max_attempts: maxAttempts,
      });
      if (error) throw failure("claim_zeffy_events", error);
      return ((data ?? []) as Record<string, unknown>[]).map((row): StoredEvent => ({
        id: String(row.id),
        type: String(row.type),
        payload: row.payload,
        attempts: typeof row.attempts === "number" ? row.attempts : 0,
      }));
    },

    async finish(id, { error, retry = false }) {
      const { error: updateError } = await supabase
        .from("zeffy_events")
        .update({
          lease_until: null,
          last_error: error === undefined ? null : error.slice(0, ERROR_LENGTH),
          ...(error !== undefined && retry ? {} : { processed_at: new Date().toISOString() }),
        })
        .eq("id", id);
      if (updateError) throw failure(`Recording Zeffy event ${id}`, updateError);
    },
  };
}

/**
 * Makes a one-time sign-in link for a member, for the welcome email: the same kind of link the
 * sign-in page emails (supabase/templates/magic-link.html), to /auth/confirm, which signs them in
 * when they press its button and then opens My Account. It works once, until Supabase Auth's
 * otp_expiry (an hour: supabase/config.jsonc); a newer link replaces it.
 */
export function createSignInLinks(supabase: SupabaseClient, siteUrl: string) {
  return async (email: string): Promise<string> => {
    const { data, error } = await supabase.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) {
      throw failure("Making a sign-in link", error ?? { message: "no token in the answer" });
    }
    const link = new URL("/auth/confirm", siteUrl);
    link.searchParams.set("token_hash", tokenHash);
    link.searchParams.set("type", "email");
    link.searchParams.set("next", ACCOUNT_PATH);
    return link.toString();
  };
}
