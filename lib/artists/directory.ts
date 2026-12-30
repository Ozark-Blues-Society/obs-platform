import "server-only";
import { connection } from "next/server";
import { cache } from "react";
import { createVisitorClient } from "@/lib/supabase/visitor";
import { artistPhotoPath, type DirectoryArtist } from "./directory-state";

// Reads for the public Artist Directory (decision 0041). Not a Server Function file: anyone can call
// those, so keep this one free of "use server".

type Row = {
  id: string;
  act_name: string;
  photo_path: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  social_links: string | null;
};

/**
 * The listings in the directory, by act name. They're read as a visitor, whoever is asking: row level
 * security also shows an artist their own listing when it isn't in the directory, and administrators
 * every one. It decides which are in it, each time: the ones filled in, whose artist's membership is
 * active and who hasn't opted out, and which no administrator has hidden
 * (supabase/migrations/20261230050000_artist_listings.sql). Throws if they can't be read.
 */
export async function listArtists(): Promise<DirectoryArtist[]> {
  await connection();
  const { data, error } = await createVisitorClient()
    .from("artist_listings")
    .select("id, act_name, photo_path, contact_email, contact_phone, website, social_links")
    .order("id");
  if (error) throw new Error(`Reading the Artist Directory failed: ${error.code} ${error.message}`);
  return ((data ?? []) as Row[])
    .map((row) => ({
      id: row.id,
      actName: row.act_name,
      photo: row.photo_path && artistPhotoPath(row.id, row.photo_path),
      contactEmail: row.contact_email,
      contactPhone: row.contact_phone,
      website: row.website,
      socialLinks: row.social_links?.split("\n") ?? [],
    }))
    .sort((a, b) => a.actName.localeCompare(b.actName, "en", { numeric: true }));
}

/** An act's photo from the directory, for a thumbnail elsewhere: its address and its alt text. */
export type DirectoryPhoto = { src: string; alt: string };

/** How long the calendar waits for the photos: they're an extra, so it then shows without them. */
const PHOTOS_TIMEOUT_MS = 3_000;

/**
 * The photos in the directory, by the account of the member whose listing each is in: the events
 * calendar knows who sent a gig by their account. As for listArtists(), they're read as a visitor, so
 * a listing that isn't in the directory (opted out, hidden, or its membership over) has no photo
 * here, whoever is asking. The database doesn't tell visitors whose a listing is, but a photo's
 * folder in Storage is its member's account. The accounts stay on the server: don't hand the map to
 * a page.
 *
 * Empty if the listings can't be read, so the calendar still shows. One read for each request.
 */
export const directoryPhotos = cache(async (): Promise<ReadonlyMap<string, DirectoryPhoto>> => {
  await connection();
  const { data, error } = await createVisitorClient()
    .from("artist_listings")
    .select("id, act_name, photo_path")
    .not("photo_path", "is", null)
    .abortSignal(AbortSignal.timeout(PHOTOS_TIMEOUT_MS));
  if (error) {
    console.error(`The calendar shows no artists' photos: ${error.code} ${error.message}`);
    return new Map();
  }
  return new Map(
    ((data ?? []) as { id: string; act_name: string; photo_path: string }[]).map((row) => [
      row.photo_path.split("/")[0],
      { src: artistPhotoPath(row.id, row.photo_path, "small"), alt: `Photo of ${row.act_name}` },
    ]),
  );
});
