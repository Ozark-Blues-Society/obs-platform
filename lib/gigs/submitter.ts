import "server-only";
import { GIG_SUBMITTERS, checkAccess, isMembershipLevel, type Access } from "@/lib/members/access";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { createClient } from "@/lib/supabase/server";

// Reads for the "Submit a gig" page and its Server Function (backlog N-1). Not a Server Function
// file: anyone can call those, so keep this one free of "use server".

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

/**
 * Whether the member may submit gigs at `now`: an active membership at the Band, Business or
 * Sponsor level (decision 0003). Otherwise the reason is "join" (never paid), "renew" (the
 * membership has ended) or "level" (an active Individual member).
 */
export function gigAccess(submitter: GigSubmitter, now: Date): Access {
  return checkAccess(
    GIG_SUBMITTERS,
    {
      kind: "member",
      userId: submitter.userId,
      level: submitter.level,
      expiresAt: submitter.expiresAt,
    },
    now,
  );
}
