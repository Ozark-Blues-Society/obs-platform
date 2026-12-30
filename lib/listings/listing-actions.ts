"use server";

import { requireUser } from "@/lib/auth/user";
import { NEW_LISTING_PATH } from "@/lib/site/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  LISTING_MESSAGES,
  areOwnPhotoPaths,
  checkListing,
  checkPhotos,
  photoPathFor,
  type ListingDraft,
  type PreparePhotosResult,
  type SubmitListingResult,
} from "./listing-state";
import { getPoster, postingAccess, type Poster } from "./poster";

// The "Post a listing" form's Server Functions (backlog K-1). Anyone can call a Server Function, so
// each checks the session and the membership itself. Everything runs as the signed-in member: row
// level security and the Storage policies enforce the same rules
// (supabase/migrations/20261126210923_listings.sql, 20261230080000_three_listing_photos.sql).
//
// A listing with photos takes three steps, so the photos go straight from the browser to Storage
// and never through the website's server (hosts limit request sizes):
//   1. preparePhotoUploads: a one-time upload link for each, to a new object in the member's own
//      folder;
//   2. the browser uploads each photo to its link;
//   3. submitListing: adds the listing, which waits for a moderator. The database checks that
//      Storage has every photo, and that they're 10 MB together at most. Until a moderator
//      approves the listing, only the poster and the moderators see it and its photos.

const BUCKET = "listing-photos";

/** The database's answer to a listing whose photos aren't all in Storage (foreign_key_violation). */
const PHOTO_NOT_IN_STORAGE = "23503";

/** Why the poster can't post, in words; null when they can. */
function postingProblem(poster: Poster): string | null {
  const access = postingAccess(poster, new Date());
  if (access.allowed) return null;
  return access.reason === "renew" ? LISTING_MESSAGES.renew : LISTING_MESSAGES.join;
}

/** Step 1: a one-time link to upload each of these photos to, if the member may post them. */
export async function preparePhotoUploads(
  photos: { size: number; type: string }[],
): Promise<PreparePhotosResult> {
  const user = await requireUser(NEW_LISTING_PATH);
  try {
    const problem = checkPhotos(photos) ?? postingProblem(await getPoster(user.id));
    if (problem) return { status: "error", message: problem };
    const storage = (await createClient()).storage.from(BUCKET);
    const uploads = await Promise.all(
      photos.map(async ({ type }) => {
        const { data, error } = await storage.createSignedUploadUrl(photoPathFor(user.id, type)!);
        if (error) throw error;
        return { path: data.path, uploadUrl: data.signedUrl };
      }),
    );
    return { status: "ready", uploads };
  } catch (cause) {
    console.error("Preparing a listing's photo uploads failed:", cause);
    return { status: "error", message: LISTING_MESSAGES.unavailable };
  }
}

/** Step 3 (or the only step, without photos): adds the listing, which waits for a moderator. */
export async function submitListing(
  input: ListingDraft & { photoPaths: unknown },
): Promise<SubmitListingResult> {
  const user = await requireUser(NEW_LISTING_PATH);
  try {
    const poster = await getPoster(user.id);
    const notAllowed = postingProblem(poster);
    if (notAllowed) return { status: "error", field: null, message: notAllowed };
    const checked = checkListing(input, poster.phone);
    if (!("listing" in checked)) return { status: "error", ...checked };
    const { listing } = checked;

    const { photoPaths } = input;
    if (!areOwnPhotoPaths(user.id, photoPaths)) {
      // The form only sends paths preparePhotoUploads made, so someone made these up.
      return { status: "error", field: null, message: LISTING_MESSAGES.unavailable };
    }
    const supabase = await createClient();
    const { error } = await supabase.from("listings").insert({
      category: listing.category,
      title: listing.title,
      body: listing.body,
      price: listing.price,
      contact_pref: listing.contactPref,
      photo_paths: photoPaths,
    });
    if (error) {
      console.error("Adding a listing failed:", error.code, error.message);
      // No listing shows the photos, so don't leave them in the bucket. If one does (a repeated
      // request), the Storage policies keep them: nobody removes a photo a listing shows.
      if (photoPaths.length > 0) await supabase.storage.from(BUCKET).remove(photoPaths);
      const message =
        error.code === PHOTO_NOT_IN_STORAGE
          ? LISTING_MESSAGES.photoNotUploaded
          : LISTING_MESSAGES.unavailable;
      return { status: "error", field: null, message };
    }
    return { status: "submitted", title: listing.title };
  } catch (cause) {
    console.error("Adding a listing failed:", cause);
    return { status: "error", field: null, message: LISTING_MESSAGES.unavailable };
  }
}
