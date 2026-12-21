import "server-only";
import {
  GIG_SUBMITTERS,
  VENUE_DIRECTORS,
  checkAccess,
  isMembershipLevel,
  type Access,
  type LockReason,
  type Viewer,
} from "@/lib/members/access";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { createClient } from "@/lib/supabase/server";
import { getDirectedVenues, type MyVenue } from "@/lib/venues/directors";

// Reads for the "Submit a gig" and "Add an event" pages and their Server Functions (backlogs N-1
// and V-4). Not a Server Function file: anyone can call those, so keep this one free of "use
// server".

/** What submitting a gig depends on: the member's membership, and their name for the editors. */
export type GigSubmitter = {
  userId: string;
  /** profiles.level: null until the first payment. */
  level: MembershipLevel | null;
  /** profiles.expires_at: null until the first payment. */
  expiresAt: string | null;
  /** First and last name from the profile; null when it has neither. */
  name: string | null;
};

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

/**
 * The signed-in member `userId` as a gig submitter. It reads as the member, whom row level
 * security lets read only their own profile. Throws if the profile can't be read.
 */
export async function getGigSubmitter(userId: string): Promise<GigSubmitter> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("first_name, last_name, level, expires_at")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    throw new Error(`Reading the member's profile failed: ${error.code} ${error.message}`);
  }
  const profile = (data ?? {}) as Record<string, unknown>;
  const name = [text(profile.first_name), text(profile.last_name)].filter(Boolean).join(" ");
  return {
    userId,
    level: isMembershipLevel(profile.level) ? profile.level : null,
    expiresAt: typeof profile.expires_at === "string" ? profile.expires_at : null,
    name: name || null,
  };
}

const viewer = ({ userId, level, expiresAt }: GigSubmitter): Viewer => ({
  kind: "member",
  userId,
  level,
  expiresAt,
});

/**
 * Whether the member may submit gigs at `now`: an active membership at the Band, Business or
 * Sponsor level (decision 0003). Otherwise the reason is "join" (never paid), "renew" (the
 * membership has ended) or "level" (an active Individual member).
 */
export function gigAccess(submitter: GigSubmitter, now: Date): Access {
  return checkAccess(GIG_SUBMITTERS, viewer(submitter), now);
}

/** The venue the member may add events at, or why they can't. */
export type VenueEventAccess =
  | { allowed: true; venue: MyVenue }
  /** Their membership (LockReason), or "not-director": the venue isn't one they direct. */
  | { allowed: false; reason: LockReason | "not-director" };

/**
 * Whether the member may add events at the venue `venueId` at `now`, as its director (decision
 * 0030): an active Business or Sponsor membership, an administrator's link to that venue, and the
 * venue still published. `venueId` is whatever was sent: the answer's venue is one of the member's
 * own (getDirectedVenues), never the caller's word for it. Throws if Supabase or Sanity can't be
 * read.
 */
export async function venueEventAccess(
  submitter: GigSubmitter,
  venueId: unknown,
  now: Date,
): Promise<VenueEventAccess> {
  const directed = await getDirectedVenues(submitter.userId, now);
  const venue = directed.find(({ id }) => id === venueId);
  if (venue) return { allowed: true, venue };
  // It directs nothing without the membership either: say which it is.
  const membership = checkAccess(VENUE_DIRECTORS, viewer(submitter), now);
  return { allowed: false, reason: membership.allowed ? "not-director" : membership.reason };
}
