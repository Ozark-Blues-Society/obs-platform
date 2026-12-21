// The venue directory (backlog M-9): venues that book blues, with their addresses and details for
// everyone, and each venue's booking contact for Band, Business and Sponsor members only
// (board-decisions §1, decision 0024). Its rows are Directory entries, which sit in the private
// dataset because of those contacts and are read here, on the server, with the read token
// (decision 0001).
//
// As for pages, posts and events (./index.ts), who sees a contact is decided twice. The query
// selects the booking contact only when $memberLevel, an active member's level or null, is one of
// BOOKING_CONTACT_LEVELS, so a contact never leaves Sanity for anyone else. Then this module
// checks the answer again before handing it on.
//
// Read Directory entries only here: never with `...`, and never through another document's query
// (a page's blocks, an event's venue). Either would skip these rules. Event pages and the
// calendar dereference the venue, which holds nothing members-only (sanity/schemas/documents/
// venue.ts). A venue's own page (backlog V-3) gets its entry's public details from
// getVenueDetails, which never selects the booking contact, for anyone.
import "server-only";
import { stegaClean } from "next-sanity";
import { connection } from "next/server";
import { activeLevel, BOOKING_CONTACT_LEVELS, seesBookingContacts } from "@/lib/members/access";
import { getViewer } from "@/lib/members/viewer";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { isConfigured } from "../env";
import { getDynamicFetchOptions, sanityFetch, type DynamicFetchOptions } from "../live";

/**
 * Directory entries with a venue, as someone whose active membership level is $memberLevel (null
 * for anyone without one) may see them: everything but the booking contact for everyone, and the
 * contact only for the levels that see it. No server code, so tests run it with groq-js.
 */
export const DIRECTORY_QUERY = `*[_type == "directoryEntry" && defined(venue)]{
  _id,
  "venue": venue->{ name, address, "slug": slug.current },
  capacity,
  pay,
  notes,
  "bookingContact": select($memberLevel in ${JSON.stringify(BOOKING_CONTACT_LEVELS)} => bookingContact{ name, email, phone })
}`;

export type DirectoryContact = { name?: string; email?: string; phone?: string };

/** A row of the directory. Text keeps its edit markers in a preview. */
export type DirectoryEntry = {
  id: string;
  /** The venue's name. */
  venue: string;
  /** The venue's address, as event pages show it. */
  address?: string;
  /** The venue's web address (its page is /venues/<slug>), once an editor has made one. */
  slug?: string;
  capacity?: string;
  pay?: string;
  notes?: string;
  /** Who books the music: only for Band, Business and Sponsor members, and only if it's filled in. */
  contact?: DirectoryContact;
};

export type VenueDirectory = {
  /** Whether the rows carry booking contacts: for Band, Business and Sponsor members. */
  contacts: boolean;
  /** Whether nobody is signed in, so the note about booking contacts can offer to sign in. */
  visitor: boolean;
  /** The rows by venue name, for everyone. */
  entries: DirectoryEntry[];
};

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
// Text people read keeps a preview's invisible edit markers, so it isn't trimmed: trim() would
// also cut the markers' U+FEFF characters.
const text = (value: unknown): string | undefined =>
  typeof value === "string" && stegaClean(value).trim() !== "" ? value : undefined;

function contactOf(value: unknown): DirectoryContact | undefined {
  const contact = fields(value);
  const name = text(contact?.name);
  const email = text(contact?.email);
  const phone = text(contact?.phone);
  if (!name && !email && !phone) return undefined;
  return { ...(name && { name }), ...(email && { email }), ...(phone && { phone }) };
}

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Turns the query's answer into the directory's rows, by venue name, skipping entries whose venue
 * is missing or has no name (a draft venue, or one that was deleted). Booking contacts stay only
 * when `withContacts`, whatever Sanity sent.
 */
export function parseDirectory(data: unknown, withContacts: boolean): DirectoryEntry[] {
  const entries = (Array.isArray(data) ? data : []).flatMap((item): DirectoryEntry[] => {
    const entry = fields(item);
    const id = typeof entry?._id === "string" ? stegaClean(entry._id) : "";
    const place = fields(entry?.venue);
    const venue = text(place?.name);
    if (!id || !venue) return [];
    const contact = withContacts ? contactOf(entry?.bookingContact) : undefined;
    const slug = typeof place?.slug === "string" ? stegaClean(place.slug).trim() : "";
    return [
      {
        id,
        venue,
        address: text(place?.address),
        ...(slug && { slug }),
        capacity: text(entry?.capacity),
        pay: text(entry?.pay),
        notes: text(entry?.notes),
        ...(contact && { contact }),
      },
    ];
  });
  return entries.sort((a, b) => byName.compare(stegaClean(a.venue), stegaClean(b.venue)));
}

/**
 * The public details of the Directory entry for the venue $venue (its ID), for the venue's page:
 * capacity, how it pays and notes, which everyone may see (decision 0024). Never the booking
 * contact, whoever asks. If the venue has more than one entry, the oldest. No server code, so tests
 * run it with groq-js.
 */
export const VENUE_DETAILS_QUERY = `*[_type == "directoryEntry" && venue._ref == $venue] | order(_createdAt asc)[0]{
  capacity,
  pay,
  notes
}`;

/** What a venue's page shows from its Directory entry. Text keeps its edit markers in a preview. */
export type VenueDetails = { capacity?: string; pay?: string; notes?: string };

/**
 * Turns VENUE_DETAILS_QUERY's answer into the details to show, or null if the venue has no entry or
 * nothing in it to show. It takes those three fields only, whatever else Sanity sent.
 */
export function parseVenueDetails(data: unknown): VenueDetails | null {
  const entry = fields(data);
  const capacity = text(entry?.capacity);
  const pay = text(entry?.pay);
  const notes = text(entry?.notes);
  if (!capacity && !pay && !notes) return null;
  return { ...(capacity && { capacity }), ...(pay && { pay }), ...(notes && { notes }) };
}

/**
 * The public details of the venue `venueId`'s Directory entry (see VENUE_DETAILS_QUERY), or null.
 * The same for everyone, so cached per venue and perspective only. It reads the request (a preview
 * shows drafts), so call it inside a <Suspense> boundary.
 */
export async function getVenueDetails(venueId: string): Promise<VenueDetails | null> {
  if (!isConfigured) return null;
  await connection();
  return parseVenueDetails(await fetchVenueDetails(venueId, await getDynamicFetchOptions()));
}

async function fetchVenueDetails(
  venue: string,
  { perspective, stega }: DynamicFetchOptions,
): Promise<unknown> {
  "use cache";
  const { data } = await sanityFetch({
    query: VENUE_DETAILS_QUERY,
    params: { venue },
    perspective,
    stega,
  });
  return data;
}

/**
 * The venue directory as this viewer may see it: every row for everyone, and booking contacts
 * only for Band, Business and Sponsor members with an active membership. It reads the session, so
 * call it inside a <Suspense> boundary.
 */
export async function listDirectory(): Promise<VenueDirectory> {
  // At request time only: whether the rows carry contacts depends on who is asking.
  await connection();
  const viewer = await getViewer();
  const level = activeLevel(viewer, new Date());
  const contacts = seesBookingContacts(level);
  const visitor = viewer.kind === "visitor";
  if (!isConfigured) return { contacts, visitor, entries: [] };
  const data = await fetchForLevel(level, await getDynamicFetchOptions());
  return { contacts, visitor, entries: parseDirectory(data, contacts) };
}

// Not exported, so nothing can ask for another level's rows: listDirectory works out the level
// from the session. Its arguments are the cache key, so each level (and null, for everyone
// without an active membership) gets its own entry, never a person. Sanity Live refreshes the
// entries when editors publish.
async function fetchForLevel(
  memberLevel: MembershipLevel | null,
  { perspective, stega }: DynamicFetchOptions,
): Promise<unknown> {
  "use cache";
  const { data } = await sanityFetch({
    query: DIRECTORY_QUERY,
    params: { memberLevel },
    perspective,
    stega,
  });
  return data;
}
