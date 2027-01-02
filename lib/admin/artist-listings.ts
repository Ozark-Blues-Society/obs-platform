import "server-only";
import { artistListingStanding, isFilledIn } from "@/lib/artists/artist-listing-state";
import { artistPhotoPath } from "@/lib/artists/directory-state";
import {
  ARTIST_LISTING_COLUMNS,
  artistListing,
  membershipOf,
  type ArtistListingRow,
  type MembershipRow,
} from "@/lib/artists/my-artist-listing";
import { createClient } from "@/lib/supabase/server";
import type { AdminArtistListing } from "./artist-listings-state";
import { personName } from "./roles-state";

type Row = ArtistListingRow & {
  id: string;
  profile_id: string;
  profiles:
    (MembershipRow & { first_name: string | null; last_name: string | null; email: string }) | null;
};

/**
 * Every artist listing that's filled in, by act name, whether or not it's in the directory (decision
 * 0041). Call it only for an administrator: it reads as the signed-in member, and row level security
 * gives anyone else the directory's and their own. Throws if the listings can't be read.
 *
 * Not a Server Function: anyone can call those, so keep this file free of "use server".
 */
export async function listArtistListings(): Promise<AdminArtistListing[]> {
  const supabase = await createClient();
  // The table refers to profiles twice (the artist, and who hid it): the hint picks the artist.
  const { data, error } = await supabase
    .from("artist_listings")
    .select(
      `id, profile_id, ${ARTIST_LISTING_COLUMNS}, profiles!artist_listings_profile_id_fkey(first_name, last_name, email, level, expires_at, auto_renew)`,
    )
    .order("id");
  if (error) {
    throw new Error(`Listing the artist listings failed: ${error.code} ${error.message}`);
  }
  // Each listing belongs to one profile, so PostgREST embeds an object. Without generated database
  // types, supabase-js can't know that.
  return ((data ?? []) as unknown as Row[])
    .flatMap((row) => {
      const listing = artistListing(row);
      const { actName, photoPath, contactEmail, contactPhone, website, socialLinks } = listing;
      const standing = artistListingStanding(listing, membershipOf(row.profiles ?? {}));
      // An artist can opt out before they fill anything in: there's nothing to hide.
      if (!row.profiles || !actName || !standing || !isFilledIn(listing)) return [];
      return {
        id: row.id,
        actName,
        photo: photoPath && artistPhotoPath(row.id, photoPath),
        contactEmail,
        contactPhone,
        website,
        socialLinks,
        standing,
        member: { id: row.profile_id, name: personName(row.profiles) },
      };
    })
    .sort((a, b) => a.actName.localeCompare(b.actName, "en", { numeric: true }));
}
