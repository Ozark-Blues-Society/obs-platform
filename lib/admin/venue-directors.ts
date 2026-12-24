import "server-only";
import { activeLevel, directsVenues, isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import { lookUpVenues } from "@/sanity/content/venues";
import { personName } from "./roles-state";
import type { DirectedVenue, VenueDirector } from "./venue-directors-state";

type LinkRow = {
  profile_id: string;
  venue_id: string;
  profiles: {
    first_name: string | null;
    last_name: string | null;
    email: string;
    level: unknown;
    expires_at: unknown;
  } | null;
};

/** Compares two names, with a missing one last (a deleted venue, a member who gave none). */
const byName = (a: string | null, b: string | null) =>
  a === null ? (b === null ? 0 : 1) : b === null ? -1 : a.localeCompare(b, "en");

/**
 * Every venue director with their venues, for the Roles screen (backlog V-2): people by last name,
 * then first name, then address, and each one's venues by name. It reads as the signed-in member,
 * so row level security gives every link only to an administrator; anyone else gets at most their
 * own. Whether each venue is still published comes from Sanity. Throws if either can't be read.
 *
 * Not a Server Function: anyone can call those, so keep this file free of "use server".
 */
export async function listVenueDirectors(now = new Date()): Promise<VenueDirector[]> {
  const supabase = await createClient();
  // The table refers to profiles twice (the director, and who added the link): the hint picks the
  // director.
  const { data, error } = await supabase
    .from("venue_directors")
    .select(
      "profile_id, venue_id, profiles!venue_directors_profile_id_fkey(first_name, last_name, email, level, expires_at)",
    );
  if (error) {
    throw new Error(`Listing venue directors failed: ${error.code} ${error.message}`);
  }
  // Each link belongs to one profile, so PostgREST embeds an object. Without generated database
  // types, supabase-js can't know that.
  const rows = (data ?? []) as unknown as LinkRow[];
  const venues = await lookUpVenues(rows.map((row) => row.venue_id));

  // Each director once, with their names for sorting.
  const entries = new Map<
    string,
    { director: VenueDirector; first: string | null; last: string | null }
  >();
  for (const row of rows) {
    const profile = row.profiles;
    if (!profile) continue;
    let entry = entries.get(row.profile_id);
    if (!entry) {
      const level = activeLevel(
        {
          kind: "member",
          userId: row.profile_id,
          level: isMembershipLevel(profile.level) ? profile.level : null,
          expiresAt: typeof profile.expires_at === "string" ? profile.expires_at : null,
        },
        now,
      );
      entry = {
        director: {
          id: row.profile_id,
          name: personName(profile),
          email: profile.email,
          canDirect: directsVenues(level),
          venues: [],
        },
        first: profile.first_name,
        last: profile.last_name,
      };
      entries.set(row.profile_id, entry);
    }
    const venue = venues.get(row.venue_id);
    const directed: DirectedVenue = {
      id: row.venue_id,
      name: venue?.name ?? null,
      published: venue?.status === "published",
    };
    entry.director.venues.push(directed);
  }

  return [...entries.values()]
    .sort(
      (a, b) =>
        byName(a.last, b.last) ||
        byName(a.first, b.first) ||
        byName(a.director.email, b.director.email),
    )
    .map(({ director }) => ({
      ...director,
      venues: director.venues.sort((a, b) => byName(a.name, b.name)),
    }));
}
