import "server-only";
import { getRoles } from "@/lib/auth/user";
import { isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import type { MemberRow } from "./members-state";

// Reads for the members screen (app/admin/members; backlog A-1) and its CSV export. Not a Server
// Function file: anyone can call those, so keep this one free of "use server".
//
// Everything is read as the signed-in staff member: row level security lets administrators and
// membership managers read every profile, and anyone else only their own
// (supabase/migrations/20261126050904_profiles_and_roles.sql).

/** Whether the signed-in member `userId` may see the member list: administrators and membership managers. */
export async function seesMemberList(userId: string): Promise<boolean> {
  const roles = await getRoles(userId);
  return roles.includes("admin") || roles.includes("membership_manager");
}

/** Rows per request: PostgREST's max_rows (supabase/config.jsonc) cuts a longer answer short. */
export const MEMBERS_PAGE = 1000;

/** A profiles row as the members screen reads it. */
export type ProfileRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
  phone: string | null;
  level: unknown;
  expires_at: string | null;
  auto_renew: boolean | null;
  joined_at: string | null;
};

export function memberRow(row: ProfileRow): MemberRow {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    level: isMembershipLevel(row.level) ? row.level : null,
    expiresAt: row.expires_at,
    autoRenew: row.auto_renew === true,
    joinedAt: row.joined_at,
  };
}

/**
 * Every profile, by last name, then first name, then email. Call it only for someone who
 * seesMemberList: row level security gives anyone else their own profile alone. Throws if the
 * profiles can't be read.
 */
export async function listMembers(): Promise<MemberRow[]> {
  const supabase = await createClient();
  const members: MemberRow[] = [];
  for (let from = 0; ; from += MEMBERS_PAGE) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, first_name, last_name, email, phone, level, expires_at, auto_renew, joined_at")
      .order("last_name", { nullsFirst: false })
      .order("first_name", { nullsFirst: false })
      .order("email")
      .order("id")
      .range(from, from + MEMBERS_PAGE - 1);
    if (error) throw new Error(`Listing the members failed: ${error.code} ${error.message}`);
    const rows = (data ?? []) as ProfileRow[];
    members.push(...rows.map(memberRow));
    if (rows.length < MEMBERS_PAGE) return members;
  }
}
