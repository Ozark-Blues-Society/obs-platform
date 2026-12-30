// What the public Artist Directory shows of a listing (decision 0041), and the address of its photo.
// No server code, so the pages and the tests can use it.

import { ARTISTS_PATH } from "@/lib/site/navigation";
import type { MyArtistListing } from "./artist-listing-state";

/** How to reach an act: what the artist chose to publish. */
export type ArtistContact = Pick<
  MyArtistListing,
  "contactEmail" | "contactPhone" | "website" | "socialLinks"
>;

/** A listing in the directory: what the artist wrote, and nothing that says which member it is. */
export type DirectoryArtist = ArtistContact & {
  id: string;
  actName: string;
  /** The address of the photo (artistPhotoPath), or null without one. */
  photo: string | null;
};

/**
 * The address of a listing's photo on this site, which app/(site)/artists/[id]/photo answers. Never
 * the photo's address in Storage: that names the member's account, and the classifieds show the same
 * account's photos beside its owner's first name. A new photo gets a new address (`v`): a browser
 * doesn't ask again for one the page has already shown. For a thumbnail, `size` asks for the photo's
 * small copy, if it has one.
 */
export function artistPhotoPath(id: string, photoPath: string, size?: "small"): string {
  const address = `${ARTISTS_PATH}/${id}/photo?v=${photoVersion(photoPath).slice(0, 8)}`;
  return size ? `${address}&size=${size}` : address;
}

/** What tells one photo from the next: the random name each upload gets, without its folder. */
export function photoVersion(photoPath: string): string {
  return photoPath.replace(/^.*\//, "").replace(/\.\w+$/, "");
}

/** Where a photo's small copy is in Storage: beside the photo, in the same member's folder. */
export function smallPhotoPath(photoPath: string): string {
  return photoPath.replace(/\.\w+$/, "-small.jpg");
}
