// Venues for their own pages (backlog V-3, decision 0030): a venue by its web address, and the web
// addresses the sitemap may list.
//
// A venue is public (sanity/schemas/documents/venue.ts): event pages and the calendar show its name,
// address and map link. So, like the board list (./board.ts), it's read directly rather than through
// the gated loaders in ./index.ts. The list of venues isn't public: that's the venue directory, for
// active members only (decision 0041), so the sitemap lists only venues with an event for everyone.
// These queries return the venue's own fields and nothing of any other document. Booking contacts
// and notes are never on a venue: they're in its Directory entry, which only ./directory.ts reads.
// A venue page's events come from lib/events/load.ts, through ./index.ts.
//
// Answers are cached per web address and perspective, and Sanity Live refreshes them when editors
// publish.
import "server-only";
import { connection } from "next/server";
import { defineQuery, stegaClean } from "next-sanity";
import { isConfigured } from "../env";
import { getDynamicFetchOptions, sanityFetch, type DynamicFetchOptions } from "../live";

/** The venue whose web address is $slug: its own fields. */
export const VENUE_QUERY = defineQuery(
  `*[_type == "venue" && slug.current == $slug][0]{ _id, name, address, mapUrl }`,
);

/**
 * The venues that have a web address, a name and an event for everyone, whose page already names
 * them, for the sitemap: the address and when it changed.
 */
export const VENUE_PAGES_QUERY = defineQuery(
  `*[_type == "venue" && defined(slug.current) && defined(name) && count(*[_type == "event" && visibility.audience == "everyone" && venue._ref == ^._id]) > 0] | order(slug.current asc) { "slug": slug.current, _updatedAt }`,
);

/** A venue as its page shows it. Text keeps its edit markers in a preview. */
export type Venue = {
  /** The venue's ID, without "drafts.": what events and Directory entries point at. */
  id: string;
  name: string;
  address?: string;
  /** The map link, without edit markers: the page links to it. */
  mapUrl?: string;
};

/** A venue's page, as the sitemap lists it. */
export type VenuePage = { slug: string; updatedAt?: string };

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
/** A value the site acts on, without a preview's edit markers. */
const plain = (value: unknown): string =>
  typeof value === "string" ? stegaClean(value).trim() : "";
/**
 * Text to show, which keeps a preview's invisible edit markers, or undefined if there's none. It
 * isn't trimmed: trim() would also cut the markers' U+FEFF characters.
 */
const display = (value: unknown): string | undefined =>
  typeof value === "string" && plain(value) ? value : undefined;

/** Turns VENUE_QUERY's answer into the venue, or null if there's none or it has no name. */
export function parseVenue(data: unknown): Venue | null {
  const venue = fields(data);
  // In the drafts perspective a draft comes under its published ID, so this is never "drafts.".
  const id = plain(venue?._id);
  const name = display(venue?.name);
  if (!id || !name) return null;
  const address = display(venue?.address);
  const mapUrl = plain(venue?.mapUrl);
  return { id, name, ...(address && { address }), ...(mapUrl && { mapUrl }) };
}

/** Turns VENUE_PAGES_QUERY's answer into the venues' pages. */
export function parseVenuePages(data: unknown): VenuePage[] {
  return (Array.isArray(data) ? data : []).flatMap((item): VenuePage[] => {
    const venue = fields(item);
    const slug = plain(venue?.slug);
    const updatedAt = plain(venue?._updatedAt);
    return slug ? [{ slug, ...(updatedAt && { updatedAt }) }] : [];
  });
}

/**
 * The venue whose web address is `slug`, or null if there's none (or no Sanity project yet). Only
 * a published venue, except in a preview, which shows drafts. It reads the request, so call it
 * inside a <Suspense> boundary.
 */
export async function getVenue(slug: string): Promise<Venue | null> {
  if (!isConfigured) return null;
  // At request time, like the other loaders: the page's events and details depend on the day.
  await connection();
  return parseVenue(await fetchVenue(slug, await getDynamicFetchOptions()));
}

/** The published venues' pages that the sitemap lists (see VENUE_PAGES_QUERY), whoever asks. */
export async function listVenuePages(): Promise<VenuePage[]> {
  if (!isConfigured) return [];
  await connection();
  return parseVenuePages(await fetchVenuePages());
}

async function fetchVenue(slug: string, { perspective, stega }: DynamicFetchOptions) {
  "use cache";
  const { data } = await sanityFetch({ query: VENUE_QUERY, params: { slug }, perspective, stega });
  return data;
}

async function fetchVenuePages() {
  "use cache";
  const { data } = await sanityFetch({
    query: VENUE_PAGES_QUERY,
    perspective: "published",
    stega: false,
  });
  return data;
}
