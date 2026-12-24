// A member's gigs as My Account lists them (decision 0003, backlog N-3): where each one stands,
// from the Sanity documents the website wrote for them and the editors then moved on. No server
// code, so the card and the tests can use it.

import type { TagTone } from "@/components/ui/tag";
import { dateInSocietyTimeZone } from "@/lib/society-time";
import { eventPath } from "@/sanity/paths";
import { SUBMISSION_STATUSES, optionTitle, type SubmissionStatus } from "@/sanity/schemas/options";

/** A gig the member sent, and where it stands. */
export type MyGig = {
  /** The event's ID without "drafts.": what it's called once it's published. */
  id: string;
  title: string;
  /** When it starts (ISO 8601), or null if the draft has no start time. */
  start: string | null;
  status: SubmissionStatus;
  /** The event page, once the gig is published. */
  path: string | null;
  /**
   * The venue's Sanity ID, when the member sent it as that venue's director (backlog V-4). Null for
   * a gig of their own.
   */
  directorOf: string | null;
};

/** How My Account names a status: as the editors see it in the Studio. */
export function gigStatusLabel(status: SubmissionStatus): string {
  return optionTitle(SUBMISSION_STATUSES, status);
}

/** The color of each status's tag, as My listings colors a listing's. */
export const GIG_STATUS_TONES: Record<SubmissionStatus, TagTone> = {
  pending: "accent",
  published: "success",
  declined: "danger",
};

const DRAFT_PREFIX = "drafts.";

/** An event document as MEMBER_GIGS_QUERY gives it (sanity/content/gig-submissions.ts). */
type Row = {
  _id?: unknown;
  title?: unknown;
  start?: unknown;
  submissionStatus?: unknown;
  slug?: unknown;
  directorOf?: unknown;
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * The member's gigs, one for each event, from the event documents Sanity has for them: drafts and
 * published copies alike. A gig is
 * - published once it has a published copy, whatever that copy's submissionStatus says (the
 *   Studio's Publish copies the draft's "pending" as it is), with what the published copy says;
 * - declined when an editor has declined the draft, or has taken the published gig off the site:
 *   the Studio's Unpublish turns the published copy back into a draft that still says
 *   "published", which the editors' Member submissions list doesn't show and Decline doesn't
 *   apply to, so it isn't waiting for anyone (backlog N-2);
 * - otherwise waiting for an editor.
 * Documents of other kinds of ID (a release's versions) aren't the member's gig, and are left out.
 */
export function myGigs(rows: unknown): MyGig[] {
  const events = new Map<string, { draft?: Row; published?: Row }>();
  for (const value of Array.isArray(rows) ? rows : []) {
    const row = (value ?? {}) as Row;
    if (typeof row._id !== "string") continue;
    const draft = row._id.startsWith(DRAFT_PREFIX);
    const id = draft ? row._id.slice(DRAFT_PREFIX.length) : row._id;
    if (!id || id.includes(".")) continue;
    const event = events.get(id) ?? {};
    if (draft) event.draft = row;
    else event.published = row;
    events.set(id, event);
  }

  return [...events].map(([id, { draft, published }]): MyGig => {
    const row = published ?? draft ?? {};
    const status: SubmissionStatus = published
      ? "published"
      : row.submissionStatus === "declined" || row.submissionStatus === "published"
        ? "declined"
        : "pending";
    const slug = text(row.slug);
    const start = text(row.start);
    return {
      id,
      title: text(row.title) || "Untitled gig",
      start: start && !Number.isNaN(Date.parse(start)) ? start : null,
      status,
      path: published && slug ? eventPath(slug) : null,
      directorOf: text(row.directorOf) || null,
    };
  });
}

/**
 * How many are waiting for an editor, of the events the member sent as the director of the venue
 * `directorOf` (what PENDING_VENUE_EVENTS_MAX counts), or of their own gigs when it's null (what
 * PENDING_GIGS_MAX counts). Neither counts the other.
 */
export function waitingCount(gigs: readonly MyGig[], directorOf: string | null): number {
  return gigs.filter((gig) => gig.status === "pending" && gig.directorOf === directorOf).length;
}

/**
 * The gigs My Account lists at `now`: every one still to come (on the Society's calendar, today's
 * all day), and every one waiting for an editor, whatever its date, since those count against the
 * member's limit. Gigs that are over and done with drop off the list. Soonest first, any without a
 * start time last.
 */
export function gigsToList(gigs: readonly MyGig[], now: Date): MyGig[] {
  const today = dateInSocietyTimeZone(now) ?? "";
  const time = (gig: MyGig) => (gig.start ? Date.parse(gig.start) : Infinity);
  return gigs
    .filter(
      (gig) =>
        gig.status === "pending" ||
        gig.start === null ||
        (dateInSocietyTimeZone(gig.start) ?? "") >= today,
    )
    .sort((a, b) => time(a) - time(b) || a.id.localeCompare(b.id));
}
