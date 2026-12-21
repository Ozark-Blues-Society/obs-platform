import "server-only";
import type { VenueChoice } from "@/lib/gigs/gig-state";
import { activeLevel, directsVenues, isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import { lookUpVenues } from "@/sanity/content/venues";

// Venue directors (backlog V-2, decision 0030): which venues a member directs right now. My Account
// and the event form (V-4) ask on every request, so a removed link, an ended membership or a venue
// an editor took down counts at once. Not a Server Function file: anyone can call those, so keep
// this one free of "use server".

/**
 * The venues the member `userId` directs at `now`, by name: the venues an administrator linked them
 * to (public.venue_directors) that are still published, while their membership is active at one
 * of VENUE_DIRECTOR_LEVELS. Empty for anyone else, without asking Sanity.
 *
 * It reads as the signed-in member, whom row level security lets read only their own links and
 * profile. Throws if Supabase or Sanity can't be read.
 */
export async function getDirectedVenues(userId: string, now = new Date()): Promise<VenueChoice[]> {
  const supabase = await createClient();
  const [profile, links] = await Promise.all([
    supabase.from("profiles").select("level, expires_at").eq("id", userId).maybeSingle(),
    supabase.from("venue_directors").select("venue_id").eq("profile_id", userId),
  ]);
  if (profile.error) {
    throw new Error(
      `Reading the member's profile failed: ${profile.error.code} ${profile.error.message}`,
    );
  }
  if (links.error) {
    throw new Error(
      `Reading the member's venue links failed: ${links.error.code} ${links.error.message}`,
    );
  }

  const membership = (profile.data ?? {}) as { level?: unknown; expires_at?: unknown };
  const level = activeLevel(
    {
      kind: "member",
      userId,
      level: isMembershipLevel(membership.level) ? membership.level : null,
      expiresAt: typeof membership.expires_at === "string" ? membership.expires_at : null,
    },
    now,
  );
  const venueIds = ((links.data ?? []) as { venue_id?: unknown }[]).flatMap(({ venue_id }) =>
    typeof venue_id === "string" ? [venue_id] : [],
  );
  if (!directsVenues(level) || venueIds.length === 0) return [];

  const venues = await lookUpVenues(venueIds);
  return [...venues.values()]
    .flatMap((venue) => (venue.status === "published" ? [{ id: venue.id, name: venue.name }] : []))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}
