// Venues for venue directors (backlogs V-2 and V-4, decision 0030): the published venues an
// administrator can link a member to on the Roles screen, and what has become of the venues members
// are linked to. A venue is public (sanity/schemas/documents/venue.ts), but the list of them is the
// members' venue directory (decision 0041), so the callers check who is asking. Reads go to Sanity's
// API, not its CDN, so a venue an editor has just published or taken down counts at once, and give
// up after a few seconds.
import "server-only";
import type { VenueChoice } from "@/lib/gigs/gig-state";
import { isConfigured } from "../env";
import { client } from "../live";

/** How long a read waits for Sanity's answer. */
export const VENUES_TIMEOUT_MS = 5_000;

/**
 * Every published venue with a name, by name. `path("*")` matches IDs without a dot: published
 * documents, not drafts or versions in a release. No server code, so tests run it with groq-js.
 */
export const PUBLISHED_VENUES_QUERY = `*[_type == "venue" && _id in path("*") && defined(name)] | order(lower(name) asc) { _id, name }`;

/**
 * The venues $ids, published, and the drafts $draftIds ("drafts." and each of $ids), which is all
 * that's left of a venue an editor has unpublished. Run in the "raw" perspective, which has both.
 */
export const VENUES_BY_ID_QUERY = `*[_type == "venue" && (_id in $ids || _id in $draftIds) && defined(name)]{ _id, name, "slug": slug.current }`;

/**
 * What became of a venue a member is linked to: published, unpublished (only an editor's draft is
 * left, with the venue's name), or deleted (nothing left). A published venue has a page at its web
 * address (venuePath() in ../paths.ts) once an editor gives it one: `slug` is null until then.
 */
export type LinkedVenue =
  | { id: string; status: "published"; name: string; slug: string | null }
  | { id: string; status: "unpublished"; name: string }
  | { id: string; status: "deleted"; name: null };

const DRAFT_PREFIX = "drafts.";

type Venue = { id: string; name: string; slug: string | null };

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The venues in a query's answer that have an ID and a name. */
function readVenues(rows: unknown): Venue[] {
  return (Array.isArray(rows) ? rows : []).flatMap((value: unknown): Venue[] => {
    const row = (value ?? {}) as { _id?: unknown; name?: unknown; slug?: unknown };
    const name = text(row.name);
    return typeof row._id === "string" && name
      ? [{ id: row._id, name, slug: text(row.slug) || null }]
      : [];
  });
}

/**
 * The published venues, by name, for the Roles screen's venue picker. Empty until the Society's
 * Sanity project is set up. Throws if Sanity can't be read.
 */
export async function listPublishedVenues(): Promise<VenueChoice[]> {
  if (!isConfigured) return [];
  const rows = await client.fetch<unknown>(
    PUBLISHED_VENUES_QUERY,
    {},
    { perspective: "published", stega: false, useCdn: false, timeout: VENUES_TIMEOUT_MS },
  );
  return readVenues(rows).map(({ id, name }) => ({ id, name }));
}

/**
 * What has become of each of the venues `ids`, by ID. Every ID gets an answer: one Sanity doesn't
 * have (or no Sanity project) is deleted. Throws if Sanity can't be read.
 */
export async function lookUpVenues(ids: readonly string[]): Promise<Map<string, LinkedVenue>> {
  const wanted = [...new Set(ids)];
  const rows =
    isConfigured && wanted.length > 0
      ? readVenues(
          await client.fetch<unknown>(
            VENUES_BY_ID_QUERY,
            { ids: wanted, draftIds: wanted.map((id) => `${DRAFT_PREFIX}${id}`) },
            { perspective: "raw", stega: false, useCdn: false, timeout: VENUES_TIMEOUT_MS },
          ),
        )
      : [];
  const found = new Map(rows.map((row) => [row.id, row]));
  return new Map(
    wanted.map((id): [string, LinkedVenue] => {
      const published = found.get(id);
      if (published) return [id, { ...published, status: "published" }];
      const draft = found.get(`${DRAFT_PREFIX}${id}`);
      if (draft) return [id, { id, status: "unpublished", name: draft.name }];
      return [id, { id, status: "deleted", name: null }];
    }),
  );
}
