// An Artist member's listing for the public Artist Directory (decision 0041): the limits, checks and
// wording that the form, its Server Functions and My Account's card share, and where a listing
// stands. No server code, so the form and the tests can use it. The database enforces the same
// limits, and the same rule for who's in the directory
// (supabase/migrations/20261230050000_artist_listings.sql).

import {
  PHONE_MAX_LENGTH,
  PROFILE_MESSAGES,
  isPhoneNumber,
  tidy,
} from "@/lib/account/profile-state";
import { looksLikeEmail } from "@/lib/auth/sign-in-state";
import type { MembershipStanding } from "@/lib/members/membership";

export const ACT_NAME_MAX_LENGTH = 100;
export const SOCIAL_LINKS_MAX = 5;
/** Five of these, one on each line, fit the database's 1,500 characters for the social links. */
export const WEB_ADDRESS_MAX_LENGTH = 290;

/**
 * The longest side of an artist's photo, in pixels, once the browser has made it smaller
 * (lib/photos/shrink-photo.ts): sharp on any card in the directory, and quick to load.
 */
export const PHOTO_LONGEST_SIDE = 1200;

/**
 * The longest side of the photo's small copy, for thumbnails such as the ones on the Events page:
 * about 20 kB, where the photo is about 200 kB. The server keeps no copy bigger than the limit.
 */
export const SMALL_PHOTO_LONGEST_SIDE = 320;
export const MAX_SMALL_PHOTO_BYTES = 100 * 1024;

export const ARTIST_LISTING_MESSAGES = {
  unavailable: "That didn't work. Please try again in a few minutes.",
  notArtist: "The Artist Directory is for members whose Artist membership is active.",
  actNameMissing: "Enter your act's name.",
  actNameTooLong: `Keep the name to ${ACT_NAME_MAX_LENGTH} characters.`,
  photoUnreadable: "That photo can't be read. Choose a JPEG, PNG or WebP photo.",
  photoTooBig: "That photo is too big. Choose a smaller one.",
  contactMissing:
    "Add at least one way to reach you: an email address, a phone number, a website or a social link.",
  emailInvalid: "Enter an email address such as booking@yourband.com, or leave it blank.",
  phoneInvalid: PROFILE_MESSAGES.phoneInvalid,
  phoneTooLong: PROFILE_MESSAGES.phoneTooLong,
  websiteInvalid: "Enter a web address such as www.yourband.com, or leave it blank.",
  addressTooLong: `Keep each web address to ${WEB_ADDRESS_MAX_LENGTH} characters.`,
  socialLinksTooMany: `Add up to ${SOCIAL_LINKS_MAX} social links.`,
} as const;

/** What the form says about a line under Social links that isn't a web address. */
export function socialLinkInvalid(line: string): string {
  const quoted = line.length > 60 ? `${line.slice(0, 60)}…` : line;
  return `“${quoted}” isn't a web address. Put one on each line, such as www.facebook.com/yourband.`;
}

/** The fields the form sends as text. */
export const TEXT_FIELDS = [
  "actName",
  "contactEmail",
  "contactPhone",
  "website",
  "socialLinks",
] as const;
export type ArtistTextField = (typeof TEXT_FIELDS)[number];

/** A field a check can fail on: also the name of its control in the form. */
export type ArtistListingField = ArtistTextField | "photo";

/** What the artist typed, field by field. */
export type ArtistListingDraft = Record<ArtistTextField, unknown>;

/** What the artist wrote, once it has passed the checks. */
export type ArtistListingDetails = {
  actName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  /** The addresses of the act's social pages, up to SOCIAL_LINKS_MAX. */
  socialLinks: string[];
};

/** The artist's own listing, as it's saved. */
export type MyArtistListing = Omit<ArtistListingDetails, "actName"> & {
  /** Null until they've filled the listing in: they can opt out before they do. */
  actName: string | null;
  /** The photo's object in the listing-photos bucket. */
  photoPath: string | null;
  optedOut: boolean;
  /** An administrator has hidden it. */
  hidden: boolean;
};

export type SaveArtistListingResult =
  | { status: "saved"; message: string }
  | { status: "error"; field: ArtistListingField | null; message: string };

export type OptOutResult = { status: "saved" } | { status: "error"; message: string };

export function readArtistListingForm(form: FormData): ArtistListingDraft {
  return Object.fromEntries(
    TEXT_FIELDS.map((name) => [name, form.get(name)]),
  ) as ArtistListingDraft;
}

/** Characters as the database counts them (char_length): an emoji is one. */
const length = (text: string) => [...text].length;
const typed = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * The web address someone typed, in full, or null if it isn't one: "www.yourband.com" becomes
 * "https://www.yourband.com/". Only ever http or https, so no link in the directory can run a
 * script: anything else ("javascript:…", "mailto:…") isn't an address once "https://" is before it.
 */
export function webAddress(text: string): string | null {
  if (/\s/.test(text)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    // Anything before an @ is an email address, or hides where the link really goes.
    if (url.username || url.password || !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** A web address as people read it: "facebook.com/yourband". */
export function shortAddress(address: string): string {
  return address.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
}

/** Checks the listing the way the database will, and tidies it, field by field as the form has them. */
export function checkArtistListing(
  draft: ArtistListingDraft,
): { details: ArtistListingDetails } | { field: ArtistListingField; message: string } {
  const problem = (field: ArtistListingField, message: string) => ({ field, message });
  const messages = ARTIST_LISTING_MESSAGES;

  const actName = tidy(typed(draft.actName));
  if (!actName) return problem("actName", messages.actNameMissing);
  if (length(actName) > ACT_NAME_MAX_LENGTH) return problem("actName", messages.actNameTooLong);

  const contactEmail = tidy(typed(draft.contactEmail));
  const contactPhone = tidy(typed(draft.contactPhone));
  const website = tidy(typed(draft.website));
  const lines = typed(draft.socialLinks)
    .split(/\r\n?|\n/)
    .map(tidy)
    .filter(Boolean);
  if (!contactEmail && !contactPhone && !website && lines.length === 0) {
    return problem("contactEmail", messages.contactMissing);
  }

  if (contactEmail && !looksLikeEmail(contactEmail)) {
    return problem("contactEmail", messages.emailInvalid);
  }
  if (length(contactPhone) > PHONE_MAX_LENGTH) {
    return problem("contactPhone", messages.phoneTooLong);
  }
  if (contactPhone && !isPhoneNumber(contactPhone)) {
    return problem("contactPhone", messages.phoneInvalid);
  }

  const websiteAddress = website ? webAddress(website) : null;
  if (website && !websiteAddress) return problem("website", messages.websiteInvalid);
  if (websiteAddress && websiteAddress.length > WEB_ADDRESS_MAX_LENGTH) {
    return problem("website", messages.addressTooLong);
  }

  if (lines.length > SOCIAL_LINKS_MAX) return problem("socialLinks", messages.socialLinksTooMany);
  const socialLinks: string[] = [];
  for (const line of lines) {
    const address = webAddress(line);
    if (!address) return problem("socialLinks", socialLinkInvalid(line));
    if (address.length > WEB_ADDRESS_MAX_LENGTH) {
      return problem("socialLinks", messages.addressTooLong);
    }
    socialLinks.push(address);
  }

  return {
    details: {
      actName,
      contactEmail: contactEmail || null,
      contactPhone: contactPhone || null,
      website: websiteAddress,
      socialLinks,
    },
  };
}

/** Whether there's a listing to show: an act name, and at least one way to reach the act. */
export function isFilledIn(listing: MyArtistListing): boolean {
  const { actName, contactEmail, contactPhone, website, socialLinks } = listing;
  return Boolean(actName && (contactEmail || contactPhone || website || socialLinks.length > 0));
}

/** Whether the member's membership is active at the Artist level, the one with a listing. */
export function isActiveArtist(membership: MembershipStanding): boolean {
  return membership.kind === "active" && membership.level === "artist";
}

/** Where an artist's listing stands: in the directory, or what keeps it out. */
export type ArtistListingStanding =
  | "public"
  /** Nothing to show yet: the artist hasn't filled it in. */
  | "empty"
  /** The artist asked not to be in the directory. */
  | "opted-out"
  /** An administrator has hidden it. */
  | "hidden"
  /** Their membership has ended. */
  | "ended"
  /** Their membership is active, but it isn't an Artist membership any more. */
  | "other-level";

/**
 * Where the member's listing stands, or null for a member who has none and gets none: someone who
 * isn't an active Artist and never filled one in. The first of these that holds is what they need
 * to know: putting that right may show the next.
 */
export function artistListingStanding(
  listing: MyArtistListing | null,
  membership: MembershipStanding,
): ArtistListingStanding | null {
  const artist = isActiveArtist(membership);
  const filledIn = listing !== null && isFilledIn(listing);
  if (!artist && !filledIn) return null;
  if (listing?.hidden) return "hidden";
  if (listing?.optedOut) return "opted-out";
  if (!artist) return membership.kind === "active" ? "other-level" : "ended";
  return filledIn ? "public" : "empty";
}

/** What the form says once the listing is saved, going by where it now stands. */
export function savedMessage(listing: Pick<MyArtistListing, "optedOut" | "hidden">): string {
  if (listing.hidden) {
    return "Saved. An administrator has hidden your listing, so it isn't public.";
  }
  if (listing.optedOut) {
    return "Saved. You've opted out of the Artist Directory, so your listing isn't public. You can opt back in on My Account.";
  }
  return "Saved. Your listing is in the Artist Directory, where anyone can see it.";
}
