// The venue directory (backlog M-9): venues that book blues, with their address, phone, contact name
// and notes, for active members only, at any level (decision 0041). Its rows are Directory entries,
// which sit in the private dataset and are read here, on the server, with the read token (decision
// 0001).
//
// As for pages, posts and events (./index.ts), who sees it is decided twice. This module asks Sanity
// only for someone whose membership is active. And its queries return nothing unless $memberLevel,
// an active member's level or null, isn't null.
//
// Read Directory entries only here: never with `...`, and never through another document's query
// (a page's blocks, an event's venue). Either would skip these rules. Event pages, the calendar and
// a venue's own page (backlog V-3) show visitors the venue's name and address from the venue itself,
// which holds nothing members-only (sanity/schemas/documents/venue.ts).
import "server-only";
import { stegaClean } from "next-sanity";
import { connection } from "next/server";
import { activeLevel, checkMembership, type MembershipAccess } from "@/lib/members/access";
import { getViewer } from "@/lib/members/viewer";
import { VENUE_FEATURES, type MembershipLevel } from "@/sanity/schemas/options";
import { isConfigured } from "../env";
import { getDynamicFetchOptions, sanityFetch, type DynamicFetchOptions } from "../live";

/**
 * Directory entries with a venue, for someone whose active membership level is $memberLevel: none
 * when it's null, for anyone without one. No server code, so tests run it with groq-js.
 */
export const DIRECTORY_QUERY = `*[_type == "directoryEntry" && $memberLevel != null && defined(venue)]{
  _id,
  "venue": venue->{ name, address, "slug": slug.current },
  "phone": bookingContact.phone,
  "contactName": bookingContact.name,
  features,
  notes
}`;

/** A row of the directory. Text keeps its edit markers in a preview. */
export type DirectoryEntry = {
  id: string;
  /** The venue's name. */
  venue: string;
  /** The venue's address, as event pages show it. */
  address?: string;
  /** The venue's web address (its page is /venues/<slug>), once an editor has made one. */
  slug?: string;
  phone?: string;
  contactName?: string;
  /** What's ticked, then the Other text: "House PA · Outdoor · Duo acts only". */
  notes?: string;
};

export type VenueDirectory = {
  /** Whether this viewer may see the directory, or why not, which decides what the lock says. */
  access: MembershipAccess;
  /** The rows by venue name; none for a viewer who may not see them. */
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

/**
 * An entry's Notes as one line: what's ticked, in the board's order, with the text box's words in
 * place of Other. Text without the tick isn't shown, as the Studio says beside it.
 */
function notesOf(entry: Fields | undefined): string | undefined {
  const ticked: unknown[] = Array.isArray(entry?.features) ? stegaClean(entry.features) : [];
  const notes = VENUE_FEATURES.filter(({ value }) => ticked.includes(value))
    .map(({ value, title }) => (value === "other" ? text(entry?.notes) : title))
    .filter((note) => note !== undefined);
  return notes.length > 0 ? notes.join(" · ") : undefined;
}

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Turns the query's answer into the directory's rows, by venue name, skipping entries whose venue
 * is missing or has no name (a draft venue, or one that was deleted). It takes the board's fields
 * only, whatever else Sanity sent.
 */
export function parseDirectory(data: unknown): DirectoryEntry[] {
  const entries = (Array.isArray(data) ? data : []).flatMap((item): DirectoryEntry[] => {
    const entry = fields(item);
    const id = typeof entry?._id === "string" ? stegaClean(entry._id) : "";
    const place = fields(entry?.venue);
    const venue = text(place?.name);
    if (!id || !venue) return [];
    const slug = typeof place?.slug === "string" ? stegaClean(place.slug).trim() : "";
    return [
      {
        id,
        venue,
        address: text(place?.address),
        ...(slug && { slug }),
        phone: text(entry?.phone),
        contactName: text(entry?.contactName),
        notes: notesOf(entry),
      },
    ];
  });
  return entries.sort((a, b) => byName.compare(stegaClean(a.venue), stegaClean(b.venue)));
}

/**
 * The venue directory as this viewer may see it: every row for members with an active membership,
 * and none for anyone else, for whom Sanity isn't asked. It reads the session, so call it inside a
 * <Suspense> boundary.
 */
export async function listDirectory(): Promise<VenueDirectory> {
  // At request time only: whether there are rows depends on who is asking.
  await connection();
  const viewer = await getViewer();
  const now = new Date();
  const access = checkMembership(viewer, now);
  const level = activeLevel(viewer, now);
  if (!access.allowed || !level || !isConfigured) return { access, entries: [] };
  const data = await fetchForLevel(DIRECTORY_QUERY, level, {}, await getDynamicFetchOptions());
  return { access, entries: parseDirectory(data) };
}

/**
 * The Notes of the Directory entry for the venue $venue (its ID), for the venue's page: for active
 * members only, like the directory. If the venue has more than one entry, the oldest. No server
 * code, so tests run it with groq-js.
 */
export const VENUE_NOTES_QUERY = `*[_type == "directoryEntry" && $memberLevel != null && venue._ref == $venue] | order(_createdAt asc)[0]{ features, notes }`;

/** Turns VENUE_NOTES_QUERY's answer into the Notes line, or null if there's nothing to show. */
export function parseVenueNotes(data: unknown): string | null {
  return notesOf(fields(data)) ?? null;
}

/**
 * The Notes from the venue `venueId`'s Directory entry, for its page, or null: always null for
 * anyone without an active membership, for whom Sanity isn't asked. It reads the session, so call
 * it inside a <Suspense> boundary.
 */
export async function getVenueNotes(venueId: string): Promise<string | null> {
  await connection();
  const level = activeLevel(await getViewer(), new Date());
  if (!level || !isConfigured) return null;
  return parseVenueNotes(
    await fetchForLevel(
      VENUE_NOTES_QUERY,
      level,
      { venue: venueId },
      await getDynamicFetchOptions(),
    ),
  );
}

// Not exported, so nothing can ask as another level: the loaders above work out the level from the
// session. Its arguments are the cache key, so each level gets its own entry, never a person.
// An entry lasts a minute at most (../live.ts), so a contact an editor removes is gone within one.
async function fetchForLevel(
  query: typeof DIRECTORY_QUERY | typeof VENUE_NOTES_QUERY,
  memberLevel: MembershipLevel,
  params: { venue?: string },
  { perspective, stega }: DynamicFetchOptions,
): Promise<unknown> {
  "use cache";
  const { data } = await sanityFetch({
    query,
    params: { ...params, memberLevel },
    perspective,
    stega,
  });
  return data;
}
