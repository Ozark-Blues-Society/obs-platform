import "server-only";
import { isMembershipLevel } from "@/lib/members/access";
import { membershipStanding, type MembershipStanding } from "@/lib/members/membership";
import { createClient } from "@/lib/supabase/server";
import type { MyArtistListing } from "./artist-listing-state";

// Reads for an Artist member's own directory listing (decision 0041), on My Account and its form.
// Not a Server Function file: anyone can call those, so keep this one free of "use server".
//
// Everything is read as the signed-in member. Row level security shows members their own listing
// and the public ones, and administrators every one, so each read here asks for the member's own.

/** The bucket listing photos live in, shared with the classifieds. */
export const ARTIST_PHOTO_BUCKET = "listing-photos";

/** How long the form's link to the listing's photo works: longer than anyone leaves it open. */
const PHOTO_LINK_SECONDS = 60 * 60;

/** The columns artistListing() reads. */
export const ARTIST_LISTING_COLUMNS =
  "act_name, photo_path, contact_email, contact_phone, website, social_links, opted_out, hidden_at";

export type ArtistListingRow = {
  act_name: string | null;
  photo_path: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  social_links: string | null;
  opted_out: boolean;
  hidden_at: string | null;
};

/** The member `userId`'s own listing, or null if they haven't got one. Throws if it can't be read. */
export async function getMyArtistListing(userId: string): Promise<MyArtistListing | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("artist_listings")
    .select(ARTIST_LISTING_COLUMNS)
    .eq("profile_id", userId)
    .maybeSingle();
  if (error) {
    throw new Error(`Reading the member's artist listing failed: ${error.code} ${error.message}`);
  }
  return data && artistListing(data as ArtistListingRow);
}

export function artistListing(row: ArtistListingRow): MyArtistListing {
  return {
    actName: row.act_name,
    photoPath: row.photo_path,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    website: row.website,
    socialLinks: row.social_links?.split("\n") ?? [],
    optedOut: row.opted_out,
    hidden: row.hidden_at !== null,
  };
}

/** Where the member `userId`'s membership stands now. Throws if their profile can't be read. */
export async function getMyMembership(userId: string): Promise<MembershipStanding> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("level, expires_at, auto_renew")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    throw new Error(`Reading the member's membership failed: ${error.code} ${error.message}`);
  }
  return membershipOf((data ?? {}) as MembershipRow);
}

/** A profile's membership columns, as Supabase returns them. */
export type MembershipRow = { level?: unknown; expires_at?: unknown; auto_renew?: unknown };

/** Where the membership on `profile` stands now. */
export function membershipOf(profile: MembershipRow): MembershipStanding {
  return membershipStanding(
    {
      level: isMembershipLevel(profile.level) ? profile.level : null,
      expiresAt: typeof profile.expires_at === "string" ? profile.expires_at : null,
      autoRenew: profile.auto_renew === true,
    },
    new Date(),
  );
}

/** A short-lived link to the member's own listing photo, or null when it can't be shown. */
export async function signMyArtistPhoto(path: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(ARTIST_PHOTO_BUCKET)
    .createSignedUrl(path, PHOTO_LINK_SECONDS);
  if (error || !data) {
    console.error("Making a link to an artist's photo failed:", error?.message);
    return null;
  }
  return data.signedUrl;
}
