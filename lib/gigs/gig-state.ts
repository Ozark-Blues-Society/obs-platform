// Member gig submissions (decision 0003, backlog N-1): the limits, checks and wording that the
// "Submit a gig" form and its Server Function share, and so does "Add an event", the same form for a
// venue's director (decision 0030, backlog V-4). No server code, so the form and the tests can use
// it. The Server Functions run every check again: anyone can call them.

import { dateInSocietyTimeZone, societyInstant } from "@/lib/society-time";

/** The event schema's limit for a title (sanity/schemas/documents/event.ts). */
export const TITLE_MAX_LENGTH = 100;
export const DESCRIPTION_MAX_LENGTH = 2000;
export const PRICE_MAX_LENGTH = 60;
export const VENUE_NAME_MAX_LENGTH = 100;
export const VENUE_ADDRESS_MAX_LENGTH = 200;
export const MAP_URL_MAX_LENGTH = 500;
export const PHOTO_ALT_MAX_LENGTH = 200;

/** How far ahead a gig may be, in days: two years, which catches a mistyped year. */
export const MAX_DAYS_AHEAD = 731;

/** The venue list's last choice: a venue that isn't on the list, which the member enters. */
export const NEW_VENUE = "new";

/**
 * The most a photo may weigh. It travels with the form through the website's server, and Netlify
 * takes at most about 4.5 MB of image in one request (6 MB, less the Base64 it adds), so the limit
 * leaves room for the rest of the form. next.config.ts lets Server Functions take that much.
 */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

/** The photo types the form takes, with the extension Sanity files each under. */
const PHOTO_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type PhotoType = keyof typeof PHOTO_EXTENSIONS;

/** For the file input's `accept`. */
export const PHOTO_TYPES = Object.keys(PHOTO_EXTENSIONS).join(",");

export function isPhotoType(type: string): type is PhotoType {
  return Object.hasOwn(PHOTO_EXTENSIONS, type);
}

export function photoExtension(type: PhotoType): string {
  return PHOTO_EXTENSIONS[type];
}

// The limits on a member's gigs (decision 0003, backlog N-3), so the editors' list stays theirs to
// work through: so many waiting for an editor at once, counted in Sanity; and a basic rate limit,
// recorded in the database (supabase/migrations/20261221232000_venue_event_submissions.sql).

/** The most gigs a member may have waiting for an editor at one time. */
export const PENDING_GIGS_MAX = 5;

/** How far apart a member's gigs must be, in seconds: no double clicks, no scripts. */
export const SECONDS_BETWEEN_GIGS = 30;

/** The most gigs a member may send in a day (the last 24 hours). */
export const GIGS_PER_DAY = 10;

// A venue's director has more room at their own venue (decision 0030, backlog V-4), so they can send
// a month of shows in one sitting. These count their events at that venue only, and the two above
// don't count those. SECONDS_BETWEEN_GIGS holds for everything a member sends.

/** The most events a venue's director may have waiting for an editor at that venue at one time. */
export const PENDING_VENUE_EVENTS_MAX = 20;

/** The most events a venue's director may send for that venue in a day (the last 24 hours). */
export const VENUE_EVENTS_PER_DAY = 25;

export const GIG_MESSAGES = {
  unavailable: "That didn't work. Please try again in a few minutes.",
  closed: "Gig submissions aren't open yet. Please check back soon.",
  join: "Posting gigs is a benefit of Band, Business and Sponsor memberships. Join at one of those levels to post your gigs.",
  renew: "Your membership has ended. Renew it to post your gigs.",
  level: "Posting gigs is a benefit of Band, Business and Sponsor memberships.",
  nameMissing:
    "Add your name under Your details on My Account first, so the editors know who sent the gig.",
  pendingFull: `You have ${PENDING_GIGS_MAX} gigs waiting for an editor, the most at one time. You can send another once an editor has looked at one of them.`,
  tooSoon: `You sent a gig a moment ago. Wait ${SECONDS_BETWEEN_GIGS} seconds, then send this one.`,
  dayFull: `You've sent ${GIGS_PER_DAY} gigs today, the most for one day. Please send this one tomorrow.`,
  titleMissing: "Add a title.",
  titleTooLong: `Keep the title to ${TITLE_MAX_LENGTH} characters.`,
  dateMissing: "Enter the date.",
  dateInvalid: "Enter a date such as 2026-12-04.",
  datePast: "That date has passed. Enter one that's still to come.",
  dateTooFar: "Enter a date within the next two years.",
  timeMissing: "Enter the start time.",
  timeInvalid: "Enter a start time such as 20:00.",
  timePast: "That time has already passed today. Check the start time.",
  venueMissing: "Choose the venue, or choose Somewhere else to enter it.",
  venueUnknown:
    "That venue isn't on our list anymore. Choose another one, or choose Somewhere else to enter it.",
  venueNameMissing: "Enter the venue's name.",
  venueNameTooLong: `Keep the venue's name to ${VENUE_NAME_MAX_LENGTH} characters.`,
  venueAddressMissing: "Enter the venue's street address and town.",
  venueAddressTooLong: `Keep the address to ${VENUE_ADDRESS_MAX_LENGTH} characters.`,
  venueMapUrlInvalid: "Enter a map link that starts with https://, or leave it blank.",
  priceTooLong: `Keep the price to ${PRICE_MAX_LENGTH} characters.`,
  descriptionMissing: "Add a description: who's playing, and anything people should know.",
  descriptionTooLong: `Keep the description to ${DESCRIPTION_MAX_LENGTH.toLocaleString("en-US")} characters.`,
  photoType: "Choose a JPEG, PNG or WebP photo.",
  photoEmpty: "That photo is empty. Choose another one.",
  photoTooBig: `That photo is over ${MAX_PHOTO_BYTES / 1024 / 1024} MB. Choose a smaller one.`,
  photoAltMissing: "Describe the photo for people who can't see it.",
  photoAltTooLong: `Keep the photo description to ${PHOTO_ALT_MAX_LENGTH} characters.`,
} as const;

/** What a venue's director reads in place of GIG_MESSAGES' own, for an event at their venue. */
export const VENUE_EVENT_MESSAGES = {
  closed: "Adding events isn't open yet. Please check back soon.",
  renew: "Your membership has ended. Renew it to add events at your venue.",
  level: "Adding events at a venue takes an active Business or Sponsor membership.",
  notDirector:
    "You can't add events at this venue: you're not listed as its director, or it isn't on the website anymore. If that's a mistake, contact the Society.",
  nameMissing:
    "Add your name under Your details on My Account first, so the editors know who sent the event.",
  pendingFull: `You have ${PENDING_VENUE_EVENTS_MAX} events at this venue waiting for an editor, the most at one time. You can send another once an editor has looked at one of them.`,
  tooSoon: `You sent one a moment ago. Wait ${SECONDS_BETWEEN_GIGS} seconds, then send this event.`,
  dayFull: `You've sent ${VENUE_EVENTS_PER_DAY} events at this venue today, the most for one day. Please send this one tomorrow.`,
} as const;

/** A field a check can fail on: also the name of its control in the form. */
export type GigField =
  | "title"
  | "date"
  | "time"
  | "venue"
  | "venueName"
  | "venueAddress"
  | "venueMapUrl"
  | "price"
  | "description"
  | "photo"
  | "photoAlt";

/** A gig as the form sends it: every value as typed or chosen. */
export type GigDraft = Partial<Record<Exclude<GigField, "photo">, unknown>>;

/** The photo's size and type, as the browser reports them; null without a photo. */
export type PhotoFacts = { size: number; type: string } | null;

/** A venue on the form's list: its Sanity ID and name. */
export type VenueChoice = { id: string; name: string };

/** Where the gig is: a venue on the list (its Sanity ID), or a new one the member entered. */
export type GigVenue =
  | { kind: "listed"; id: string }
  | { kind: "new"; name: string; address: string; mapUrl: string | null };

/** A gig that passed the checks, tidied, ready to become a Sanity draft. */
export type GigDetails = {
  title: string;
  /** The day it's on, YYYY-MM-DD, on the Society's calendar. */
  date: string;
  /** When it starts: an ISO 8601 timestamp. */
  start: string;
  venue: GigVenue;
  price: string | null;
  description: string;
  /** The photo's description, when there's a photo. */
  photoAlt: string | null;
};

export type GigProblem = { field: GigField; message: string };

export type SubmitGigResult =
  | { status: "submitted"; title: string }
  | { status: "error"; field: GigField | null; message: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a date input sends: 2026-12-04. */
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** What a time input sends: 20:00 (with seconds only if they're zero). */
const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/;
/**
 * A venue's Sanity ID: letters, digits, dashes and underscores, as the Studio and the fixtures make
 * them. No dots, so it can't name a draft (drafts.) or anything else outside the published
 * documents. The database accepts the same for a venue's director (public.venue_directors).
 */
export const VENUE_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
/** One line: trimmed, with any run of spaces, tabs or line breaks made one space. */
const oneLine = (value: unknown): string => text(value).trim().replace(/\s+/g, " ");
/** Several lines: trimmed, with plain line breaks. */
const lines = (value: unknown): string => text(value).replace(/\r\n?/g, "\n").trim();

/** The calendar date in `value` (2026-12-04), or null if it isn't a real one. */
function readDate(value: string): { year: number; month: number; day: number } | null {
  const match = DATE.exec(value);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  return real ? { year, month, day } : null;
}

/** A map link: an https web address with a host, as the venue schema takes. */
function isMapUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "";
  } catch {
    return false;
  }
}

/** Checks the photo's size and type before it's sent; null when it's fine. */
export function checkPhoto(photo: { size: number; type: string }): string | null {
  if (!isPhotoType(photo.type)) return GIG_MESSAGES.photoType;
  if (photo.size <= 0) return GIG_MESSAGES.photoEmpty;
  if (photo.size > MAX_PHOTO_BYTES) return GIG_MESSAGES.photoTooBig;
  return null;
}

/**
 * Checks a gig in the order the form shows its fields, and tidies it: one-line fields on one line,
 * the description and the address with plain line breaks, everything trimmed. The date and start
 * time are on the Society's clocks (Central Time), and the gig must start after `now`.
 */
export function checkGig(
  draft: GigDraft,
  photo: PhotoFacts,
  now: Date,
): { gig: GigDetails } | GigProblem {
  const title = oneLine(draft.title);
  if (!title) return { field: "title", message: GIG_MESSAGES.titleMissing };
  if (title.length > TITLE_MAX_LENGTH) {
    return { field: "title", message: GIG_MESSAGES.titleTooLong };
  }

  const dateText = text(draft.date).trim();
  if (!dateText) return { field: "date", message: GIG_MESSAGES.dateMissing };
  const date = readDate(dateText);
  if (!date) return { field: "date", message: GIG_MESSAGES.dateInvalid };
  const today = dateInSocietyTimeZone(now) ?? "";
  if (dateText < today) return { field: "date", message: GIG_MESSAGES.datePast };
  if (Date.UTC(date.year, date.month - 1, date.day) > now.getTime() + MAX_DAYS_AHEAD * DAY_MS) {
    return { field: "date", message: GIG_MESSAGES.dateTooFar };
  }

  const timeText = text(draft.time).trim();
  if (!timeText) return { field: "time", message: GIG_MESSAGES.timeMissing };
  const time = TIME.exec(timeText);
  if (!time) return { field: "time", message: GIG_MESSAGES.timeInvalid };
  const start = societyInstant({ ...date, hour: Number(time[1]), minute: Number(time[2]) });
  if (start.getTime() <= now.getTime()) {
    return { field: "time", message: GIG_MESSAGES.timePast };
  }

  let venue: GigVenue;
  const choice = text(draft.venue);
  if (choice === NEW_VENUE) {
    const name = oneLine(draft.venueName);
    if (!name) return { field: "venueName", message: GIG_MESSAGES.venueNameMissing };
    if (name.length > VENUE_NAME_MAX_LENGTH) {
      return { field: "venueName", message: GIG_MESSAGES.venueNameTooLong };
    }
    const address = lines(draft.venueAddress);
    if (!address) return { field: "venueAddress", message: GIG_MESSAGES.venueAddressMissing };
    if (address.length > VENUE_ADDRESS_MAX_LENGTH) {
      return { field: "venueAddress", message: GIG_MESSAGES.venueAddressTooLong };
    }
    const mapUrl = text(draft.venueMapUrl).trim();
    if (mapUrl && (mapUrl.length > MAP_URL_MAX_LENGTH || !isMapUrl(mapUrl))) {
      return { field: "venueMapUrl", message: GIG_MESSAGES.venueMapUrlInvalid };
    }
    venue = { kind: "new", name, address, mapUrl: mapUrl || null };
  } else if (VENUE_ID.test(choice)) {
    venue = { kind: "listed", id: choice };
  } else {
    return { field: "venue", message: GIG_MESSAGES.venueMissing };
  }

  const price = oneLine(draft.price);
  if (price.length > PRICE_MAX_LENGTH) {
    return { field: "price", message: GIG_MESSAGES.priceTooLong };
  }

  const description = lines(draft.description);
  if (!description) return { field: "description", message: GIG_MESSAGES.descriptionMissing };
  if (description.length > DESCRIPTION_MAX_LENGTH) {
    return { field: "description", message: GIG_MESSAGES.descriptionTooLong };
  }

  let photoAlt: string | null = null;
  if (photo) {
    const problem = checkPhoto(photo);
    if (problem) return { field: "photo", message: problem };
    photoAlt = oneLine(draft.photoAlt);
    if (!photoAlt) return { field: "photoAlt", message: GIG_MESSAGES.photoAltMissing };
    if (photoAlt.length > PHOTO_ALT_MAX_LENGTH) {
      return { field: "photoAlt", message: GIG_MESSAGES.photoAltTooLong };
    }
  }

  return {
    gig: {
      title,
      date: dateText,
      start: start.toISOString(),
      venue,
      price: price || null,
      description,
      photoAlt,
    },
  };
}

/**
 * The photo's real type, from its first bytes, or null if it isn't a JPEG, PNG or WebP image. The
 * browser's word for the type comes from the file's name, so the server checks the bytes.
 */
export function sniffPhotoType(bytes: Uint8Array): PhotoType | null {
  const starts = (offset: number, ...expected: number[]) =>
    bytes.length >= offset + expected.length &&
    expected.every((byte, index) => bytes[offset + index] === byte);
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  // "RIFF", four bytes of length, then "WEBP".
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}
