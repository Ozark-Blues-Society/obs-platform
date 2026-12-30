// Hiding and showing artist listings (decision 0041): what the admin's Artist Directory screen lists,
// and the wording administrators see. No server code, so the list and the tests can use it.

import type { ArtistListingStanding } from "@/lib/artists/artist-listing-state";
import type { DirectoryArtist } from "@/lib/artists/directory-state";
import { isListingId } from "@/lib/listings/public-state";

export const ADMIN_ARTISTS_PATH = "/admin/artists";

/** A listing as administrators see it: what's in it, whose it is, and where it stands. */
export type AdminArtistListing = DirectoryArtist & {
  standing: ArtistListingStanding;
  member: { id: string; name: string };
};

export type HideListingState =
  { status: "idle" } | { status: "done"; message: string } | { status: "error"; message: string };

export const HIDE_LISTING_MESSAGES = {
  notAdmin: "Only administrators can hide artist listings.",
  gone: "That listing is gone: its member's account was deleted.",
  unavailable: "Listings can't be hidden or shown right now. Please try again in a few minutes.",
} as const;

/** Where a listing stands, in the list's tag. */
export const STANDING_LABELS: Record<ArtistListingStanding, string> = {
  public: "In the directory",
  hidden: "Hidden",
  "opted-out": "Opted out",
  ended: "Membership ended",
  "other-level": "No longer an Artist member",
  empty: "Not filled in",
};

export function hiddenMessage(actName: string, hidden: boolean): string {
  return hidden
    ? `“${actName}” is hidden. People don't see it in the Artist Directory any more.`
    : `“${actName}” isn't hidden any more.`;
}

/** The value of a listing's Hide or Show again button: what setListingHidden() receives. */
export function hideValue(id: string, hide: boolean): string {
  return `${hide ? "hide" : "show"}:${id}`;
}

/** Reads a button's value back. Null for anything hideValue() doesn't produce. */
export function parseHideValue(
  value: FormDataEntryValue | null,
): { id: string; hide: boolean } | null {
  const [, change, id] = /^(hide|show):(.*)$/.exec(typeof value === "string" ? value : "") ?? [];
  return isListingId(id) ? { id, hide: change === "hide" } : null;
}
