// Fixed choices shared by the schemas, the site and the tests. Each list's `value` is what Sanity
// stores and the site reads; `title` is what editors see. Changing a value needs a code change (and
// probably a content migration); changing a title doesn't.
//
// Imports name their files in full (".ts"): the end-to-end tests' Zeffy stand-in loads this file
// in plain Node, through lib/members/levels.ts.

import { OLD_ADDRESS_SLUGS } from "../../lib/site/redirects.ts";

/** The Society's events and publishing times are in the Ozarks' time zone (Central Time). */
export const SOCIETY_TIME_ZONE = "America/Chicago";

/**
 * Membership levels (docs/spec/board-decisions.md §1, decision 0041), as stored on member profiles
 * (scripts/fixtures/members.mts LEVELS). There are no family memberships (§2).
 */
export const MEMBERSHIP_LEVELS = [
  { value: "individual", title: "Individual" },
  { value: "artist", title: "Artist" },
  { value: "sponsor", title: "Sponsor" },
] as const;

/**
 * Levels the Society no longer has (decision 0041), each with the level that counts in its place.
 * No member has one, but a page, post, event or Site settings row saved before then may still name
 * one (sanity/content/stored-levels.ts):
 * - Artist replaces Band.
 * - What only Business members got goes to Sponsor, the level above it. Business members became
 *   Individual, so counting it as Individual would open it to every member.
 */
export const RETIRED_LEVELS = [
  { value: "band", title: "Band", now: "artist" },
  { value: "business", title: "Business", now: "sponsor" },
] as const satisfies readonly { value: string; title: string; now: MembershipLevel }[];

/** Who can see a page, post or event (decision 0001; gated on the server by M-7). */
export const AUDIENCES = [
  { value: "everyone", title: "Everyone" },
  { value: "members", title: "Members only, any level" },
  { value: "levels", title: "Only some membership levels" },
] as const;

/** Page templates from the approved concept (docs/design/prototype.html). */
export const PAGE_TEMPLATES = [
  { value: "standard", title: "Standard page" },
  { value: "directory", title: "Directory" },
  { value: "spotlight", title: "Band Spotlight" },
  { value: "promo", title: "Promo Feature" },
] as const;

/** Where a page shows in the site's menus (the concept's "Show in menu"; D-2 draws the menus). */
export const MENU_PLACEMENTS = [
  { value: "none", title: "Don't add to a menu" },
  { value: "main", title: "Main menu" },
  { value: "events", title: "Main menu, under Events" },
  { value: "about", title: "Main menu, under About" },
  { value: "member-resources", title: "Main menu, under Member Resources" },
  { value: "footer", title: "Footer" },
] as const;

/** Event categories from the concept and the fixtures (scripts/fixtures/events.mts). */
export const EVENT_CATEGORIES = [
  { value: "concert", title: "Concert" },
  { value: "jam", title: "Jam" },
  { value: "workshop", title: "Workshop" },
  { value: "society", title: "Society" },
] as const;

/** Blog categories from the concept. */
export const POST_CATEGORIES = [
  { value: "recap", title: "Recap" },
  { value: "band-spotlight", title: "Band Spotlight" },
  { value: "society-news", title: "Society News" },
  { value: "education", title: "Education" },
] as const;

/**
 * How an event repeats. "monthly" keeps the weekday and its place in the month, as in the
 * concept's "Every month (same weekday)": a first date on the first Friday repeats on every first
 * Friday. P-2 expands the dates.
 */
export const RECURRENCE_FREQUENCIES = [
  { value: "none", title: "Does not repeat" },
  { value: "weekly", title: "Every week, on the same weekday" },
  { value: "monthly", title: "Every month, on the same weekday (for example, the first Friday)" },
] as const;

/**
 * Where a gig a member submitted stands (decision 0003): the website sets pending when it saves
 * the draft; the editors' review (backlog N-2) moves it on, and My Account shows it (N-3).
 */
export const SUBMISSION_STATUSES = [
  { value: "pending", title: "Waiting for an editor" },
  { value: "published", title: "Published" },
  { value: "declined", title: "Declined" },
] as const;

/** How a sponsor tier's sponsors appear on the Sponsors page (P-4). */
export const LOGO_PLACEMENTS = [
  { value: "large", title: "Large logo" },
  { value: "logo", title: "Logo" },
  { value: "name", title: "Name only, no logo" },
] as const;

/**
 * What the venue directory's Notes can say about a venue, one tick box each, in the board's order
 * (decision 0041). `other` has a text box of its own (./documents/directory-entry.ts).
 */
export const VENUE_FEATURES = [
  { value: "house-pa", title: "House PA" },
  { value: "seasonal", title: "Seasonal" },
  { value: "outdoor", title: "Outdoor" },
  { value: "smoking", title: "Smoking venue" },
  { value: "all-ages", title: "All ages" },
  { value: "other", title: "Other" },
] as const;

/** Forms the form block can show. Each one is built in code (the volunteer form is P-5). */
export const FORMS = [
  { value: "volunteer", title: "Volunteer sign-up (sent to the volunteer coordinator)" },
] as const;

/** The most ways to help a volunteer form may offer as tick boxes, and the most each may hold. */
export const HELP_OPTIONS_MAX = 12;
export const HELP_OPTION_MAX_LENGTH = 80;

export const SOCIAL_PLATFORMS = [
  { value: "facebook", title: "Facebook" },
  { value: "instagram", title: "Instagram" },
  { value: "youtube", title: "YouTube" },
  { value: "tiktok", title: "TikTok" },
  { value: "bluesky", title: "Bluesky" },
  { value: "threads", title: "Threads" },
  { value: "x", title: "X (Twitter)" },
] as const;

/**
 * First parts of web addresses that belong to the app's own routes, so a page can't use them as
 * its web address (pages live at /<web address>). A test checks that every top-level route folder
 * in app/ is listed; the rest are routes the architecture plans (docs/spec/architecture.md), and
 * /join, where the header's Join button goes (Membership Benefits & Join, M-4). The old site's
 * addresses that redirect are added too (P-7's redirects map): a page there would never show.
 */
export const RESERVED_PAGE_SLUGS: readonly string[] = [
  "account",
  "admin",
  "api",
  "artists", // the Artist Directory (decision 0041)
  "auth",
  "blog",
  "classifieds",
  "contact",
  "dev", // the component gallery at /dev/components, in development only (D-3)
  "donate",
  "draft-mode",
  "events",
  "files",
  "join",
  "privacy",
  "sign-in",
  "sponsors",
  "studio",
  "terms",
  "venues", // each venue's page, /venues/<web address> (V-3)
  ...OLD_ADDRESS_SLUGS,
];

export type Option = { readonly value: string; readonly title: string };
export type OptionValue<T extends readonly Option[]> = T[number]["value"];
export type MembershipLevel = OptionValue<typeof MEMBERSHIP_LEVELS>;
export type Audience = OptionValue<typeof AUDIENCES>;
export type RecurrenceFrequency = OptionValue<typeof RECURRENCE_FREQUENCIES>;
export type SubmissionStatus = OptionValue<typeof SUBMISSION_STATUSES>;

/** A mutable copy of an option list, in the shape Sanity's `options.list` expects. */
export function optionList<T extends readonly Option[]>(
  options: T,
): { value: string; title: string }[] {
  return options.map(({ value, title }) => ({ value, title }));
}

/** The title editors see for a stored value, or the value itself if it isn't in the list. */
export function optionTitle(options: readonly Option[], value: string | undefined): string {
  return options.find((option) => option.value === value)?.title ?? value ?? "";
}
