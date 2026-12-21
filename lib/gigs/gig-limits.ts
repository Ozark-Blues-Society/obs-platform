import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { GIGS_PER_DAY, SECONDS_BETWEEN_GIGS, VENUE_EVENTS_PER_DAY } from "./gig-state";

// The basic rate limit on member gigs (decision 0003, backlog N-3): a member's gigs at least
// SECONDS_BETWEEN_GIGS apart and at most GIGS_PER_DAY a day, counted by the database
// (supabase/migrations/20261221232000_venue_event_submissions.sql), one gig at a time. The events a
// venue's director sends for their venue are counted for that venue, up to VENUE_EVENTS_PER_DAY,
// apart from the member's own gigs (backlog V-4). The service role records them: members have no
// access to the record. Not a Server Function file: anyone can call those, so keep this one free of
// "use server".

/** Which limit refused a gig. */
export type GigPaceRefusal = "too-soon" | "day-full";

/** record_gig_submission()'s refusals, by error code. */
const REFUSALS = new Map<string, GigPaceRefusal>([
  ["OB401", "too-soon"],
  ["OB402", "day-full"],
]);

/**
 * Records a gig the member `profileId` is sending, unless it comes too soon after their last one or
 * past the day's limit. `directorOf` is the venue's Sanity ID when they send it as that venue's
 * director, and null for a gig of their own. Gives the record's id, to take it back with
 * forgetGigSubmission() if the gig then isn't saved, or the limit that refused it. Throws if the
 * database can't be reached.
 */
export async function recordGigSubmission(
  profileId: string,
  directorOf: string | null,
): Promise<{ recorded: number } | { refused: GigPaceRefusal }> {
  const { data, error } = await createAdminClient().rpc("record_gig_submission", {
    p_profile_id: profileId,
    p_min_seconds: SECONDS_BETWEEN_GIGS,
    p_daily_limit: directorOf === null ? GIGS_PER_DAY : VENUE_EVENTS_PER_DAY,
    ...(directorOf !== null && { p_venue_id: directorOf }),
  });
  const refused = error && REFUSALS.get(error.code);
  if (refused) return { refused };
  if (error || typeof data !== "number") {
    throw new Error(`Recording the gig failed: ${error?.code} ${error?.message}`);
  }
  return { recorded: data };
}

/**
 * Takes back the record of a gig that wasn't saved, so it doesn't count against the member's
 * limits and they can send it again. A failure is logged, not thrown: the member is already being
 * told the gig didn't go through.
 */
export async function forgetGigSubmission(id: number): Promise<void> {
  const { error } = await createAdminClient().from("gig_submissions").delete().eq("id", id);
  if (error) console.error("Taking back the record of an unsaved gig failed:", error.code);
}
