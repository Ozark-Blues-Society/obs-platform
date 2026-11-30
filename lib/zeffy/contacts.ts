// A member's Zeffy contact follows their profile (backlog Z-4, decision 0007 "Contacts"). When a
// member joins or changes their details, PUT /api/v1/contacts, an upsert keyed by email, gives
// Zeffy their name and phone, so Zeffy's records and its email tool match the site's. Zeffy
// contacts have no tags, lists or external ids: the email is the only link between the two.
//
// Who calls it: saveProfile (lib/account/profile-actions.ts) when a member changes their name or
// phone on My Account; for a member whose account a membership payment made (M-5), the webhook's
// event run (lib/zeffy/run-events.ts) and the payment review list's Process again. Recording a
// check or cash payment (A-1) is to call it too.
import "server-only";
import { getZeffyClient } from "./client";
import type { ZeffyUpsertContactRequest } from "./schemas";

/** How long an upsert may keep trying: a 429 that asks for a longer wait fails at once. */
const UPSERT_BUDGET_MS = 10_000;

/** What a Zeffy contact gets from a profile: null for what the profile doesn't have. */
export interface ContactDetails {
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
}

export interface MemberContact extends ContactDetails {
  /** The member's profile id. A failure's log line names it, never the address. */
  profileId: string;
  /** profiles.email, the address they sign in with: Zeffy finds the contact by it. */
  email: string;
}

/** What an upsert did. "off": ZEFFY_API_KEY isn't set. "failed": the reason is in the log. */
export type ZeffyContactUpsert = "off" | "created" | "updated" | "failed";

/**
 * The upsert's body. Zeffy changes only the fields it's sent and clears one sent as null. A field
 * the profile doesn't have is left out, since Zeffy may have it from a ticket or a donation, unless
 * `previous` shows the member just emptied it: then it goes as null, so Zeffy drops it too.
 * Profiles hold no postal address, so the contact's address is left alone.
 */
function upsertRequest(
  member: MemberContact,
  previous: ContactDetails | undefined,
): ZeffyUpsertContactRequest {
  const value = (field: keyof ContactDetails) =>
    member[field] || (previous?.[field] ? null : undefined);
  const first_name = value("firstName");
  const last_name = value("lastName");
  const phone_number = value("phone");
  return {
    email: member.email,
    ...(first_name === undefined ? {} : { first_name }),
    ...(last_name === undefined ? {} : { last_name }),
    ...(phone_number === undefined ? {} : { phone_number }),
  };
}

/** The error as text for the log, without the member's address. */
function withoutAddress(error: unknown, email: string): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  if (!email) return text;
  const address = new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return text.replace(address, "[address]");
}

/**
 * Updates the member's Zeffy contact with their details, or creates it. `previous` is what the
 * profile held before the change, when the caller knows it (see upsertRequest). Call it once the
 * profile is saved, inside `after()` from next/server so the answer isn't held up:
 *
 *     after(() => upsertZeffyContact(member, previous));
 *
 * Does nothing while ZEFFY_API_KEY is unset. Never throws: it logs a failure, without the address,
 * and the member's next change sends their details again.
 */
export async function upsertZeffyContact(
  member: MemberContact,
  previous?: ContactDetails,
): Promise<ZeffyContactUpsert> {
  try {
    const client = getZeffyClient({ deadline: Date.now() + UPSERT_BUDGET_MS });
    if (!client) return "off";
    const { created } = await client.upsertContact(upsertRequest(member, previous));
    return created ? "created" : "updated";
  } catch (error) {
    console.error(
      `Upserting the Zeffy contact of profile ${member.profileId} failed: ` +
        withoutAddress(error, member.email),
    );
    return "failed";
  }
}
