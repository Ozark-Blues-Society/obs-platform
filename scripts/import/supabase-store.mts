/**
 * The import's store on a Supabase project, with its secret (service role) key: the only key that
 * can make accounts and call record_import_payment.
 */
import { createClient } from "@supabase/supabase-js";
import type { ImportStore } from "./run.mts";

/** A Supabase or Auth error as a message: its code and message, never its details (row values). */
function failure(what: string, error: { code?: string; message: string }): Error {
  return new Error(`${what} failed: ${error.code ? `${error.code} ` : ""}${error.message}`);
}

export function supabaseImportStore(url: string, secretKey: string): ImportStore {
  const supabase = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    async profilesWithEmail(email) {
      const { data, error } = await supabase.rpc("members_with_email", { p_email: email });
      if (error) throw failure("Looking up the address", error);
      return ((data ?? []) as { id: string; expires_at: string | null }[]).map((row) => ({
        id: row.id,
        expiresAt: row.expires_at,
      }));
    },

    async importPayment(profileId) {
      const { data, error } = await supabase
        .from("payments")
        .select("id, period_end")
        .eq("profile_id", profileId)
        .eq("kind", "import")
        .maybeSingle();
      if (error) throw failure("Reading the import payment", error);
      return data ? { id: String(data.id), periodEnd: data.period_end as string | null } : null;
    },

    async createAccount(email) {
      // Confirmed when it's made: sign-ups are off, and an unconfirmed account's sign-in link
      // request would be a sign-up, which Auth refuses (README, Sign-in). Auth sends no email.
      const { data, error } = await supabase.auth.admin.createUser({ email, email_confirm: true });
      if (error?.code === "email_exists") return "exists";
      if (error || !data.user) throw failure("Making the account", error ?? { message: "no user" });
      return { id: data.user.id };
    },

    async recordImport(profileId, member) {
      const { data, error } = await supabase
        .rpc("record_import_payment", {
          p_profile_id: profileId,
          p_level: member.level,
          p_expires_at: member.expiresAt.toISOString(),
          p_paid_at: member.paidAt.toISOString(),
          p_joined_at: member.joinedAt.toISOString(),
          p_first_name: member.firstName,
          p_last_name: member.lastName,
          p_phone: member.phone,
        })
        .single();
      if (error) throw failure("Recording the membership", error);
      const { outcome } = data as { outcome: string };
      if (
        outcome !== "imported" &&
        outcome !== "already_imported" &&
        outcome !== "has_membership"
      ) {
        throw new Error(`record_import_payment answered ${outcome}`);
      }
      return outcome;
    },
  };
}
