// Classifieds listings (backlog K-1): the categories, limits, checks and wording that the "Post a
// listing" form and its Server Functions share. No server code, so the form and the tests can use
// it. The database enforces the same limits (supabase/migrations/20261126210923_listings.sql, and
// 20261230080000_three_listing_photos.sql for the photos).

/**
 * The three categories (board-decisions §7, decision 0041), as the listings table stores them.
 * `audience` is who sees a category's live listings: everyone, or active members. Row level
 * security enforces it (supabase/migrations/20261230021500_classifieds_three_categories.sql).
 */
export const LISTING_CATEGORIES = [
  { value: "musicians_wanted", title: "Musicians Wanted / Available", audience: "everyone" },
  { value: "gear", title: "Gear", audience: "everyone" },
  { value: "member_connect", title: "Member Connect", audience: "members" },
] as const;

export type ListingCategory = (typeof LISTING_CATEGORIES)[number]["value"];

/** Whether only active members see a category's live listings: Member Connect's. */
export function isMembersOnly(category: string): boolean {
  return LISTING_CATEGORIES.some(
    ({ value, audience }) => value === category && audience === "members",
  );
}

/**
 * How the poster wants to be contacted: by email, through the website (their address stays
 * private), or by phone, at the number on their profile.
 */
export type ContactPreference = "email" | "phone";

export const TITLE_MAX_LENGTH = 100;
export const BODY_MAX_LENGTH = 2000;
/** The most a price can be: the listings table keeps up to 999,999.99. */
const PRICE_MAX = 999_999.99;

/** The form's file inputs: one for each photo a listing may have (decision 0041, item 7). */
export const PHOTO_FIELDS = ["photo1", "photo2", "photo3"] as const;
export type PhotoField = (typeof PHOTO_FIELDS)[number];

/** The most photos a listing may have. */
export const MAX_PHOTOS = PHOTO_FIELDS.length;

/** The most a listing's photos may weigh together, and so the most the bucket takes for one. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

/**
 * The longest side of a listing's photo, in pixels, once the browser has made it smaller
 * (lib/photos/shrink-photo.ts): sharp on the listing's page, and three weigh far less than 10 MB.
 */
export const PHOTO_LONGEST_SIDE = 1600;

/** The photo types the listing-photos bucket accepts, with the extension each is stored under. */
const PHOTO_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

/** For the file input's `accept`. */
export const PHOTO_TYPES = Object.keys(PHOTO_EXTENSIONS).join(",");

/** The extension a photo of this type is stored under, or null for a type the bucket refuses. */
function photoExtension(type: string): string | null {
  return Object.hasOwn(PHOTO_EXTENSIONS, type)
    ? PHOTO_EXTENSIONS[type as keyof typeof PHOTO_EXTENSIONS]
    : null;
}

/** How long an approved listing runs (board-decisions §7). */
export const LISTING_DAYS = 60;

export const LISTING_MESSAGES = {
  unavailable: "That didn't work. Please try again in a few minutes.",
  join: "Posting in the classifieds is a member benefit. Join the Society to post a listing.",
  renew: "Your membership has ended. Renew it to post a listing.",
  categoryMissing: "Choose a category.",
  titleMissing: "Give your listing a title.",
  titleTooLong: `Keep the title to ${TITLE_MAX_LENGTH} characters.`,
  bodyMissing: "Describe what you're offering or looking for.",
  bodyTooLong: `Keep the details to ${BODY_MAX_LENGTH.toLocaleString("en-US")} characters.`,
  priceInvalid: "Enter the price in dollars, such as 650 or 19.99, or leave it blank.",
  priceTooHigh: "Enter a price under $1,000,000.",
  contactMissing: "Choose how people should contact you.",
  phoneMissing:
    "Your profile has no phone number, so people can contact you by email only. Choose email.",
  photoUnreadable: "That photo can't be read. Choose a JPEG, PNG or WebP photo.",
  photosTooMany: `A listing can have up to ${MAX_PHOTOS} photos.`,
  photosTooBig: "Your photos are over 10 MB together. Choose smaller ones.",
  photoNotUploaded:
    "A photo didn't finish uploading, so the listing wasn't sent. Check your connection and try again.",
} as const;

/** A field a check can fail on: also the name of its control(s) in the form. */
export type ListingField = "category" | "title" | "body" | "price" | PhotoField | "contactPref";

/** A listing as the form sends it: every value as typed or chosen. */
export type ListingDraft = {
  category: unknown;
  title: unknown;
  body: unknown;
  price: unknown;
  contactPref: unknown;
};

/** A listing that passed the checks, ready for the listings table. */
export type ListingDetails = {
  category: ListingCategory;
  title: string;
  body: string;
  price: number | null;
  contactPref: ContactPreference;
};

export type ListingProblem = { field: ListingField; message: string };

function isCategory(value: unknown): value is ListingCategory {
  return LISTING_CATEGORIES.some((category) => category.value === value);
}

/** The price in dollars from what the poster typed ("650", "$1,200", "19.99"); blank is none. */
export function parsePrice(value: unknown): { price: number | null } | { problem: string } {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return { price: null };
  const digits = text.replace(/^\$\s*/, "").replaceAll(",", "");
  if (!/^\d+(\.\d{1,2})?$/.test(digits)) return { problem: LISTING_MESSAGES.priceInvalid };
  const price = Number(digits);
  return price > PRICE_MAX ? { problem: LISTING_MESSAGES.priceTooHigh } : { price };
}

/**
 * Checks a listing the way the database will, and tidies it: the title on one line, the details
 * with plain line breaks, both trimmed. `phone` is the poster's phone number, if their profile
 * has one: choosing phone needs it.
 */
export function checkListing(
  draft: ListingDraft,
  phone: string | null,
): { listing: ListingDetails } | ListingProblem {
  if (!isCategory(draft.category)) {
    return { field: "category", message: LISTING_MESSAGES.categoryMissing };
  }
  const title = typeof draft.title === "string" ? draft.title.trim().replace(/\s+/g, " ") : "";
  if (!title) return { field: "title", message: LISTING_MESSAGES.titleMissing };
  if (title.length > TITLE_MAX_LENGTH) {
    return { field: "title", message: LISTING_MESSAGES.titleTooLong };
  }
  const body = typeof draft.body === "string" ? draft.body.replace(/\r\n?/g, "\n").trim() : "";
  if (!body) return { field: "body", message: LISTING_MESSAGES.bodyMissing };
  if (body.length > BODY_MAX_LENGTH) {
    return { field: "body", message: LISTING_MESSAGES.bodyTooLong };
  }
  const price = parsePrice(draft.price);
  if ("problem" in price) return { field: "price", message: price.problem };
  const contactPref = draft.contactPref;
  if (contactPref !== "email" && contactPref !== "phone") {
    return { field: "contactPref", message: LISTING_MESSAGES.contactMissing };
  }
  if (contactPref === "phone" && !phone) {
    return { field: "contactPref", message: LISTING_MESSAGES.phoneMissing };
  }
  return { listing: { category: draft.category, title, body, price: price.price, contactPref } };
}

/** What's wrong with the photos the browser is about to upload for one listing, or null. */
export function checkPhotos(photos: { size: number; type: string }[]): string | null {
  if (photos.length > MAX_PHOTOS) return LISTING_MESSAGES.photosTooMany;
  if (!photos.every(({ type, size }) => photoExtension(type) && size > 0)) {
    return LISTING_MESSAGES.photoUnreadable;
  }
  const total = photos.reduce((sum, { size }) => sum + size, 0);
  return total > MAX_PHOTO_BYTES ? LISTING_MESSAGES.photosTooBig : null;
}

/**
 * Where a member's photo goes in the listing-photos bucket: their own folder, then a new random
 * name with the type's extension. Null for a type the bucket doesn't take.
 */
export function photoPathFor(userId: string, type: string): string | null {
  const extension = photoExtension(type);
  return extension ? `${userId}/${crypto.randomUUID()}.${extension}` : null;
}

const PHOTO_PATH = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

/**
 * Whether a listing by the member `userId` can show these photos: a few, each at a path that
 * photoPathFor made for them, and none twice.
 */
export function areOwnPhotoPaths(userId: string, paths: unknown): paths is string[] {
  return (
    Array.isArray(paths) &&
    paths.length <= MAX_PHOTOS &&
    new Set(paths).size === paths.length &&
    paths.every((path) => typeof path === "string" && PHOTO_PATH.exec(path)?.[1] === userId)
  );
}

export type PreparePhotosResult =
  | { status: "ready"; uploads: { path: string; uploadUrl: string }[] }
  | { status: "error"; message: string };

export type SubmitListingResult =
  | { status: "submitted"; title: string }
  | { status: "error"; field: ListingField | null; message: string };
