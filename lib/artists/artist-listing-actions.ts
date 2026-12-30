"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth/user";
import { MAX_PHOTO_BYTES, sniffPhotoType } from "@/lib/gigs/gig-state";
import { photoPathFor } from "@/lib/listings/listing-state";
import { ACCOUNT_PATH, ARTIST_LISTING_PATH } from "@/lib/site/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  ARTIST_LISTING_MESSAGES,
  checkArtistListing,
  isActiveArtist,
  readArtistListingForm,
  savedMessage,
  type ArtistListingField,
  type OptOutResult,
  type SaveArtistListingResult,
} from "./artist-listing-state";
import { ARTIST_PHOTO_BUCKET, getMyArtistListing, getMyMembership } from "./my-artist-listing";

// The Server Functions of an Artist member's directory listing (decision 0041): saving the form,
// and opting out or back in. Anyone can call a Server Function, so each checks the session, and
// saving checks the membership too. Everything runs as the member: the database's row level
// security and guard trigger decide the same things, and only administrators can hide a listing
// (supabase/migrations/20261230050000_artist_listings.sql).

type Columns = {
  act_name?: string;
  photo_path?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  website?: string | null;
  social_links?: string | null;
  opted_out?: boolean;
};

type Saved = { opted_out: boolean; hidden_at: string | null };

const DUPLICATE = "23505";

/** Changes the member's listing, adding it when they have none. Null when neither works. */
async function saveRow(
  supabase: SupabaseClient,
  userId: string,
  columns: Columns,
): Promise<Saved | null> {
  const listings = supabase.from("artist_listings");
  const change = () =>
    listings.update(columns).eq("profile_id", userId).select("opted_out, hidden_at").maybeSingle();
  let { data, error } = await change();
  if (!error && !data) {
    // The database fills in whose it is: the member's (its default is auth.uid()).
    ({ data, error } = await listings.insert(columns).select("opted_out, hidden_at").single());
    // Added in another tab in the meantime: change that one.
    if (error?.code === DUPLICATE) ({ data, error } = await change());
  }
  if (error || !data) {
    console.error("Saving an artist's listing failed:", error?.code, error?.message);
    return null;
  }
  return data as Saved;
}

/** The photo the form sent, or null when it sent none. */
function photoIn(form: FormData): File | null {
  const value = form.get("photo");
  return value instanceof File && value.size > 0 ? value : null;
}

/** Saves the artist's listing from its form, with the photo the browser made smaller, if any. */
export async function saveArtistListing(form: FormData): Promise<SaveArtistListingResult> {
  const user = await requireUser(ARTIST_LISTING_PATH);
  const failure = (field: ArtistListingField | null, message: string): SaveArtistListingResult => ({
    status: "error",
    field,
    message,
  });
  try {
    if (!isActiveArtist(await getMyMembership(user.id))) {
      return failure(null, ARTIST_LISTING_MESSAGES.notArtist);
    }
    const checked = checkArtistListing(readArtistListingForm(form));
    if ("field" in checked) return failure(checked.field, checked.message);
    const { actName, contactEmail, contactPhone, website, socialLinks } = checked.details;

    const photo = photoIn(form);
    if (photo && photo.size > MAX_PHOTO_BYTES) {
      return failure("photo", ARTIST_LISTING_MESSAGES.photoTooBig);
    }
    const bytes = photo ? new Uint8Array(await photo.arrayBuffer()) : null;
    const type = bytes ? sniffPhotoType(bytes) : null;
    if (bytes && !type) return failure("photo", ARTIST_LISTING_MESSAGES.photoUnreadable);

    const supabase = await createClient();
    const storage = supabase.storage.from(ARTIST_PHOTO_BUCKET);
    const before = (await getMyArtistListing(user.id))?.photoPath ?? null;
    let photoPath = before;
    if (bytes && type) {
      const path = photoPathFor(user.id, type)!;
      const { error } = await storage.upload(path, bytes, { contentType: type });
      if (error) {
        console.error("Uploading an artist's photo failed:", error.message);
        return failure(null, ARTIST_LISTING_MESSAGES.unavailable);
      }
      photoPath = path;
    } else if (form.get("removePhoto") === "on") {
      photoPath = null;
    }

    const saved = await saveRow(supabase, user.id, {
      act_name: actName,
      // Only when it changes: another tab may have replaced or removed the photo in the meantime.
      ...(photoPath !== before ? { photo_path: photoPath } : {}),
      contact_email: contactEmail,
      contact_phone: contactPhone,
      website,
      social_links: socialLinks.length > 0 ? socialLinks.join("\n") : null,
    });
    // The photo no listing shows now goes from the bucket: the old one once it's replaced or
    // removed, or the new one when the listing couldn't be saved. One left behind (a failure here,
    // or two tabs saving at once) is deleted with the member's records.
    if (photoPath !== before) {
      const unused = saved ? before : photoPath;
      if (unused) {
        const { error } = await storage.remove([unused]);
        if (error) console.error("Removing an artist's photo failed:", error.message);
      }
    }
    if (!saved) return failure(null, ARTIST_LISTING_MESSAGES.unavailable);

    // The form shows the photo, and My Account the listing: render them afresh.
    refresh();
    return {
      status: "saved",
      message: savedMessage({ optedOut: saved.opted_out, hidden: saved.hidden_at !== null }),
    };
  } catch (cause) {
    console.error("Saving an artist's listing failed:", cause);
    return failure(null, ARTIST_LISTING_MESSAGES.unavailable);
  }
}

/**
 * Takes the member's listing out of the directory, or puts it back, whatever their membership is:
 * an artist whose membership ended can make sure it doesn't come back when they renew.
 */
export async function setArtistOptOut(input: { optedOut?: unknown }): Promise<OptOutResult> {
  const user = await requireUser(ACCOUNT_PATH);
  const { optedOut } = input;
  if (typeof optedOut !== "boolean") {
    return { status: "error", message: ARTIST_LISTING_MESSAGES.unavailable };
  }
  try {
    const saved = await saveRow(await createClient(), user.id, { opted_out: optedOut });
    if (!saved) return { status: "error", message: ARTIST_LISTING_MESSAGES.unavailable };
    refresh();
    return { status: "saved" };
  } catch (cause) {
    console.error("Changing an artist's opt-out failed:", cause);
    return { status: "error", message: ARTIST_LISTING_MESSAGES.unavailable };
  }
}
