// The former members' records in Supabase
// (supabase/migrations/20261221233000_delete_former_members.sql), through a client with the service
// role: the functions are for server code only. lib/supabase/admin.ts makes that client.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { FormerMemberStore } from "./former-members";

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
  };
}
