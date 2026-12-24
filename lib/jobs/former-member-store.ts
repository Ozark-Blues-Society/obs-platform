// The former members' records in Supabase
// (supabase/migrations/20261221233000_delete_former_members.sql and
// 20261222020000_five_year_deletion_details.sql), through a client with the service role: the
// functions and gig_sender_removals are for server code only. lib/supabase/admin.ts makes that
// client.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { FormerMemberStore } from "./former-members";

/** How many notes notedGigSenders() reads at a time: far more than come due in a day. */
const NOTES_AT_A_TIME = 50;

function failure(what: string, error: { code?: string; message: string }): Error {
  return new Error(`${what}: ${error.code ? `${error.code} ` : ""}${error.message}`);
}

export function createFormerMemberStore(supabase: SupabaseClient): FormerMemberStore {
  return {
    async due(now) {
      const { data, error } = await supabase.rpc("former_members_to_delete", {
        p_now: now.toISOString(),
      });
      if (error) throw failure("former_members_to_delete", error);
      if (!Array.isArray(data) || !data.every((id) => typeof id === "string")) {
        throw new Error("former_members_to_delete returned something other than profile ids");
      }
      return data;
    },

    async delete(profileId, now) {
      const { data, error } = await supabase.rpc("delete_former_member", {
        p_profile_id: profileId,
        p_now: now.toISOString(),
      });
      if (error) throw failure("delete_former_member", error);
      if (typeof data !== "boolean") throw new Error("delete_former_member returned no answer");
      return data;
    },

    async deletePaymentsWithoutMember(now) {
      const { data, error } = await supabase.rpc("delete_payments_without_member", {
        p_now: now.toISOString(),
      });
      if (error) throw failure("delete_payments_without_member", error);
      if (typeof data !== "number") {
        throw new Error("delete_payments_without_member returned no count");
      }
      return data;
    },

    async notedGigSenders() {
      const { data, error } = await supabase
        .from("gig_sender_removals")
        .select("profile_id")
        .order("account_deleted_at")
        .order("profile_id")
        .limit(NOTES_AT_A_TIME);
      if (error) throw failure("Reading gig_sender_removals", error);
      const ids: unknown[] = (data ?? []).map(
        (row: { profile_id?: unknown } | null) => row?.profile_id,
      );
      if (!ids.every((id) => typeof id === "string")) {
        throw new Error("gig_sender_removals returned something other than profile ids");
      }
      return ids as string[];
    },

    async forgetGigSender(profileId) {
      const { error } = await supabase
        .from("gig_sender_removals")
        .delete()
        .eq("profile_id", profileId);
      if (error) throw failure("Deleting from gig_sender_removals", error);
    },
  };
}
