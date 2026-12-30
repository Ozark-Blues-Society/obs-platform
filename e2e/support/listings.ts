import { expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FIXTURE_PASSWORD } from "./member-files";
import { clientAs } from "./supabase-auth";

// Classifieds listings for the tests that need some, made with the rights the site has. Its server
// code (the service role) can't add a listing or say why one was rejected, because the site does
// both as whoever is signed in. So the poster adds each listing here and a moderator rejects one,
// and the service role does the rest: it approves a listing, and sets the dates a test needs.
const MODERATOR = "dale.ramsey@example.com";
const DAY = 24 * 60 * 60 * 1000;

export type ListingFixture = {
  category: string;
  title: string;
  body: string;
  price?: number;
  contact_pref?: "email" | "phone";
  /** Photos already in Storage, in the poster's folder. */
  photo_paths?: string[];
  /** Pending, as the form leaves it, unless set. */
  status?: "pending" | "live" | "rejected" | "expired";
  /** When a live or expired listing's 60 days end. Unless set, 60 days from now. */
  expiresAt?: string;
  /** The moderator's reason, for a rejected one. */
  rejectReason?: string;
};

/**
 * Adds `poster`'s listings, one after another, so each is newer than the one before, and returns
 * their ids in the same order. Only an active member can post, so the poster is one while this
 * runs. Their membership is then set back to what it was.
 */
export async function addListings(
  admin: SupabaseClient,
  poster: { id: string; email: string; password: string },
  listings: ListingFixture[],
): Promise<string[]> {
  /** Changes one row, and fails if the client may not, or if no row is there to change. */
  const change = async (
    client: SupabaseClient,
    table: "profiles" | "listings",
    id: string,
    values: Record<string, unknown>,
  ) => {
    const { error } = await client.from(table).update(values).eq("id", id).select("id").single();
    expect(error, `changing ${id} in ${table}`).toBeNull();
  };

  const { data: membership, error } = await admin
    .from("profiles")
    .select("level, expires_at")
    .eq("id", poster.id)
    .single();
  expect(error, `reading ${poster.email}'s membership`).toBeNull();
  const tomorrow = new Date(Date.now() + DAY).toISOString();
  await change(admin, "profiles", poster.id, { level: "artist", expires_at: tomorrow });

  const asPoster = await clientAs(poster.email, poster.password);
  const ids: string[] = [];
  for (const { status = "pending", expiresAt, rejectReason, ...written } of listings) {
    const { data, error: addError } = await asPoster
      .from("listings")
      .insert(written)
      .select("id")
      .single();
    expect(addError, `adding the listing ${written.title}`).toBeNull();
    const id = (data as { id: string }).id;
    ids.push(id);

    if (status === "rejected") {
      const asModerator = await clientAs(MODERATOR, FIXTURE_PASSWORD);
      await change(asModerator, "listings", id, { status, reject_reason: rejectReason });
    } else if (status !== "pending") {
      // Approving a listing sets its dates, counted from now, so the test's own come after that.
      await change(admin, "listings", id, { status: "live" });
      const dates = expiresAt && {
        approved_at: new Date(Date.parse(expiresAt) - 60 * DAY).toISOString(),
        expires_at: expiresAt,
      };
      await change(admin, "listings", id, { status, ...dates });
    }
  }

  await change(admin, "profiles", poster.id, membership!);
  return ids;
}
