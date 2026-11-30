import "server-only";
import type { MailerLiteSyncSummary } from "@/lib/mailerlite/sync";
import { syncMembersToMailerLite } from "@/lib/mailerlite/on-change";
import { createAdminClient } from "@/lib/supabase/admin";
import { getZeffyClient } from "@/lib/zeffy/client";
import { moveZeffyContact, type ZeffyContactMove } from "@/lib/zeffy/contacts";

/** What following a change of address did, for each service that keeps the member's address. */
export interface EmailChangeFollowed {
  mailerLite: MailerLiteSyncSummary | "off";
  zeffy: ZeffyContactMove;
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

const sameAddress = (a: unknown, b: string) =>
  typeof a === "string" && a.toLowerCase() === b.toLowerCase();

/**
 * Brings the two services that keep a member's address in line after their sign-in address
 * changed (op-0vy.31), once both confirmation links are used. MailerLite: the member sync sees the
 * profile's new address and gives their subscriber it (lib/mailerlite/sync.ts). Zeffy: the
 * member's contact moves from the old address to the new one (moveZeffyContact). Call it inside
 * `after()` from next/server, so the member's answer isn't held up:
 *
 *     after(() => followEmailChange(profileId, newEmail));
 *
 * Each part does nothing while its service is off. Never throws: each part logs what failed,
 * without addresses. The nightly MailerLite sync catches a failed sync; a failed Zeffy move isn't
 * tried again (the volunteer guide's Zeffy contacts page says what to do).
 */
export async function followEmailChange(
  profileId: string,
  email: string,
): Promise<EmailChangeFollowed> {
  const [mailerLite, zeffy] = await Promise.all([
    syncMembersToMailerLite([profileId]),
    moveZeffyContactOf(profileId, email),
  ]);
  return { mailerLite, zeffy };
}

/**
 * Moves the member's Zeffy contact from the address they had to `email`. By now Supabase Auth has
 * forgotten the old address: the record of address changes has it (email_address_changes, written
 * by a trigger in the same transaction as the change). Only the latest change counts, and only
 * when it's this one, to `email`: after another change since, the contact is left as it is.
 */
async function moveZeffyContactOf(profileId: string, email: string): Promise<ZeffyContactMove> {
  // Nothing to read while Zeffy is off.
  if (!getZeffyClient()) return "off";
  try {
    const admin = createAdminClient();
    const [change, profile] = await Promise.all([
      admin
        .from("email_address_changes")
        .select("old_email, new_email")
        .eq("profile_id", profileId)
        .order("changed_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("profiles")
        .select("email, first_name, last_name, phone")
        .eq("id", profileId)
        .maybeSingle(),
    ]);
    if (change.error) {
      throw new Error(`reading the address change: ${change.error.code} ${change.error.message}`);
    }
    if (profile.error) {
      throw new Error(`reading the profile: ${profile.error.code} ${profile.error.message}`);
    }
    const latest = change.data as Record<"old_email" | "new_email", unknown> | null;
    const row = profile.data as Record<
      "email" | "first_name" | "last_name" | "phone",
      unknown
    > | null;
    const oldEmail = text(latest?.old_email);
    if (!row || !oldEmail || !sameAddress(latest?.new_email, email)) {
      console.error(
        `Moving the Zeffy contact of profile ${profileId} was skipped: its latest change of ` +
          "address isn't the one just confirmed.",
      );
      return "failed";
    }
    const member = {
      profileId,
      email: text(row.email) ?? email,
      firstName: text(row.first_name),
      lastName: text(row.last_name),
      phone: text(row.phone),
    };
    return await moveZeffyContact(member, oldEmail);
  } catch (error) {
    // The messages above name no address, nor do the Supabase errors they quote.
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`Moving the Zeffy contact of profile ${profileId} failed: ${reason}`);
    return "failed";
  }
}
