import "server-only";
import type { VenueChoice } from "@/lib/gigs/gig-state";
import { activeLevel, isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import { lookUpVenues } from "@/sanity/content/venues";

// Venue directors (backlog V-2, decision 0030): which venues a member directs right now. Any active
// member an administrator links to a venue directs it (decision 0041). My Account and the event
// form (V-4) ask on every request, so a removed link, an ended membership or a venue an editor took
// down counts at once. Not a Server Function file: anyone can call those, so keep this one free of
// "use server".

/** A venue the signed-in member directs. */
export type MyVenue = VenueChoice & {
  /** Its page's web address (venuePath()), or null while an editor hasn't given it one. */
  slug: string | null;
};

/**
 * The Sanity IDs of the venues an administrator linked the member `userId` to
 * (public.venue_directors), while their membership is active at `now`. Empty for anyone else.
 * Whether each is still published is Sanity's to say: see getDirectedVenues().
 *
 * It reads as the signed-in member, whom row level security lets read only their own links and
 * profile. Throws if Supabase can't be read.
 */
export async function getDirectedVenueIds(userId: string, now = new Date()): Promise<string[]> {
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
  if (level === null) return [];
  return ((links.data ?? []) as { venue_id?: unknown }[]).flatMap(({ venue_id }) =>
    typeof venue_id === "string" ? [venue_id] : [],
  );
}

/** The venues `ids` that are published, by name. Throws if Sanity can't be read. */
export async function getPublishedVenues(ids: readonly string[]): Promise<MyVenue[]> {
  const venues = await lookUpVenues(ids);
  return [...venues.values()]
    .flatMap((venue) =>
      venue.status === "published" ? [{ id: venue.id, name: venue.name, slug: venue.slug }] : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/**
 * The venues the member `userId` directs at `now`, by name: those of getDirectedVenueIds() that are
 * still published. Empty for anyone else, without asking Sanity. Throws if Supabase or Sanity
 * can't be read.
 */
export async function getDirectedVenues(userId: string, now = new Date()): Promise<MyVenue[]> {
  const ids = await getDirectedVenueIds(userId, now);
  return ids.length > 0 ? getPublishedVenues(ids) : [];
}
