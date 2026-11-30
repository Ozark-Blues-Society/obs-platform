// A member's Zeffy contact follows their profile (backlog Z-4, decision 0007 "Contacts"). When a
// member joins or changes their details, PUT /api/v1/contacts, an upsert keyed by email, gives
// Zeffy their name and phone, so Zeffy's records and its email tool match the site's. Zeffy
// contacts have no tags, lists or external ids: the email is the only link between the two.
//
// Who calls it: saveProfile (lib/account/profile-actions.ts) when a member changes their name or
// phone on My Account; for a member whose account a membership payment made (M-5), the webhook's
// event run (lib/zeffy/run-events.ts) and the payment review list's Process again. Recording a
// check or cash payment (A-1) is to call it too.
//
// A change of sign-in address (op-0vy.31) moves the contact instead: moveZeffyContact, below.
import "server-only";
import { getZeffyClient, isZeffyError } from "./client";
import type { ZeffyUpsertContactRequest } from "./schemas";

/** How long an upsert or a move may keep trying: a 429 that asks for a longer wait fails at once. */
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

/** What a move did: "moved" the contact to the new address, or upserted under it instead. */
export type ZeffyContactMove = ZeffyContactUpsert | "moved";

/**
 * The contact's name and phone, as an upsert or a move sends them. Zeffy changes only the fields
 * it's sent and clears one sent as null. A field the profile doesn't have is left out, since Zeffy
 * may have it from a ticket or a donation, unless `previous` shows the member just emptied it: then
 * it goes as null, so Zeffy drops it too. Profiles hold no postal address, so the contact's address
 * is left alone.
 */
function contactFields(member: MemberContact, previous: ContactDetails | undefined) {
  const value = (field: keyof ContactDetails) =>
    member[field] || (previous?.[field] ? null : undefined);
  const first_name = value("firstName");
  const last_name = value("lastName");
  const phone_number = value("phone");
  return {
    ...(first_name === undefined ? {} : { first_name }),
    ...(last_name === undefined ? {} : { last_name }),
    ...(phone_number === undefined ? {} : { phone_number }),
  };
}

/** The upsert's body: the member's address, and their name and phone (contactFields). */
function upsertRequest(
  member: MemberContact,
  previous: ContactDetails | undefined,
): ZeffyUpsertContactRequest {
  return { email: member.email, ...contactFields(member, previous) };
}

/** The error as text for the log, without the member's addresses. */
function withoutAddress(error: unknown, ...emails: string[]): string {
  let text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  for (const email of emails.filter(Boolean)) {
    const address = new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    text = text.replace(address, "[address]");
  }
  return text;
}

const sameAddress = (a: string | null, b: string) => a?.toLowerCase() === b.toLowerCase();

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

/**
 * Moves the member's Zeffy contact from the address they signed in with to their new one, after
 * a change of sign-in address (op-0vy.31), so the contact keeps their payment history under the
 * new address. An upsert can't: PUT /contacts finds contacts by address and never changes one, so
 * it would make a second contact. Call it once the change is done, inside `after()` from
 * next/server, as upsertZeffyContact is called. It:
 *   1. finds the contact under the old address (GET /contacts?email=): one whose primary address
 *      it is, since a contact that has it only as a secondary address is filed under another;
 *   2. gives that contact the new address, with the member's name and phone, in one PATCH;
 *   3. upserts under the new address instead when there's nothing to move (no such contact, or
 *      more than one), or when another contact already has the new address (409
 *      email_already_used). In that last case Zeffy keeps both contacts, and the log says so:
 *      someone can merge them in Zeffy.
 *
 * Does nothing while ZEFFY_API_KEY is unset. Never throws: it logs a failure, without either
 * address.
 */
export async function moveZeffyContact(
  member: MemberContact,
  previousEmail: string,
): Promise<ZeffyContactMove> {
  try {
    const client = getZeffyClient({ deadline: Date.now() + UPSERT_BUDGET_MS });
    if (!client) return "off";
    if (!sameAddress(member.email, previousEmail)) {
      const found = await client.listContacts({ email: previousEmail });
      const filed = found.filter((contact) => sameAddress(contact.email, previousEmail));
      if (filed.length === 1) {
        try {
          const changes = { email: member.email, ...contactFields(member, undefined) };
          if (await client.updateContact(filed[0].id, changes)) return "moved";
          // null: the contact was deleted since the search, so there's nothing left to move.
        } catch (error) {
          if (!isZeffyError(error, "email_already_used")) throw error;
          console.warn(
            `The new address of profile ${member.profileId} already has a Zeffy contact, so ` +
              "their old contact keeps the old address: merge the two in Zeffy.",
          );
        }
      } else if (filed.length > 1) {
        console.warn(
          `Profile ${member.profileId}'s old address has ${filed.length} Zeffy contacts, so ` +
            "none was moved: the member's details went to the contact under the new address.",
        );
      }
    }
    const { created } = await client.upsertContact(upsertRequest(member, undefined));
    return created ? "created" : "updated";
  } catch (error) {
    console.error(
      `Moving the Zeffy contact of profile ${member.profileId} failed: ` +
        withoutAddress(error, member.email, previousEmail),
    );
    return "failed";
  }
}
