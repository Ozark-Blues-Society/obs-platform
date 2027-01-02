// The calendar's events, date by date (backlog P-2), for the events pages, the blocks that list
// upcoming events (C-2's upcoming events block, P-1's home page) and the venues' pages (V-3). Events
// are read through sanity/content, so a viewer who may not see a members-only event gets it without
// its venue (decision 0001). ./occurrences.ts expands the repeats.
//
// Like every sanity/content loader, these read the session: call them inside a <Suspense> boundary.
import "server-only";
import { stegaClean } from "next-sanity";
import { directoryPhotos, type DirectoryPhoto } from "@/lib/artists/directory";
import { isoDate, societyInstant, societyWallClock } from "@/lib/society-time";
import { listGatedItems, type GatedItem } from "@/sanity/content";
import { eventPath } from "@/sanity/paths";
import { EVENT_CATEGORIES, optionTitle } from "@/sanity/schemas/options";
import { EVENT_LENGTH_MS, occurrencesBetween, readSchedule } from "./occurrences";
import type { PostedBy } from "./posted-by";

/**
 * What a calendar reads of an event besides its public fields, if the viewer may see it:
 * - where it is. The address is for the calendar's search, which finds events by town (./search.ts);
 * - which member's account sent it, to find the photo in their artist listing (decision 0041). It
 *   stays on the server: occurrencesOf turns it into the photo. Not for an event a venue's director
 *   sent (decision 0030): it's the venue's, so a photo of the director's own act would say the wrong
 *   band is playing.
 */
export const EVENT_LIST_CONTENT =
  '{ "venue": venue->{ name, address }, "sentBy": select(!defined(submittedBy.directorOf) => submittedBy.profileId) }';

/**
 * The events that may happen from $from to $to: those that start in that time, and repeating ones
 * that start before $to and repeat until $fromDate (a date on the Society's calendar) or later, or
 * have no last date yet. It may find more than happen, never fewer: occurrencesBetween then picks
 * the dates. Public fields only (start and recurrence), as sanity/content requires.
 */
export const EVENT_WINDOW_FILTER =
  'dateTime(start) < dateTime($to) && (dateTime(start) >= dateTime($from) || (recurrence.frequency in ["weekly", "monthly"] && (!defined(recurrence.until) || recurrence.until >= $fromDate)))';

/**
 * The events a venue's page lists: those for everyone (audience everyone) at the venue $venue (its
 * ID). Members-only events stay off venue pages for every viewer (docs/design/venue-director-
 * events.md), because only members may see where one happens.
 *
 * The venue is a members-only field of a members-only event, and sanity/content asks for filters on
 * public fields only. This one uses it only beside the audience test: for any other event that test
 * is false, and in GROQ false && anything is false, so the condition is false whatever the event's
 * venue. Which events come back says nothing about where a members-only event is. Keep the audience
 * test.
 */
export const VENUE_EVENTS_FILTER = 'visibility.audience == "everyone" && venue._ref == $venue';

/** One date of an event, as calendars and event cards show it. */
export type EventOccurrence = {
  /** Unique for each date: the event's id and this date's start. */
  key: string;
  eventId: string;
  /** The event page's web address, and its last part. */
  href: string;
  slug: string;
  title: string;
  /** This date's start, as an ISO 8601 instant. */
  startsAt: string;
  /** The category as stored ("jam") and as shown ("Jam"), or null. */
  category: string | null;
  categoryTitle: string | null;
  /** How the event repeats, or null if it doesn't. */
  repeats: "weekly" | "monthly" | null;
  /** Whether the event is only for members, or only some levels. */
  membersOnly: boolean;
  /** Whether this viewer may not see the event: then there's no venue. */
  locked: boolean;
  /** The venue's name and address, only for viewers who may see the event. */
  venue: string | null;
  address: string | null;
  /** The prices as editors wrote them: "$15", "$10". */
  priceText: string | null;
  memberPrice: string | null;
  /** Who posted it: a member (a gig, or a venue director's event) or the Society. Never which one. */
  postedBy: PostedBy;
  /**
   * For an event an Artist member sent, the photo of their act, while their listing is in the Artist
   * Directory. Only in the lists that ask for it.
   */
  artistPhoto?: DirectoryPhoto;
};

type EventContent = {
  venue?: { name?: unknown; address?: unknown } | null;
  sentBy?: unknown;
};
type ListedEvent = GatedItem<"event", EventContent>;
type Photos = ReadonlyMap<string, DirectoryPhoto>;

/**
 * Every date of every event from `from` (included) to `to` (excluded), earliest first, with the
 * photos of the artists who sent them: the calendar's month.
 */
export async function loadEventOccurrences(from: Date, to: Date): Promise<EventOccurrence[]> {
  const events = await listEvents(from, to);
  const photos = await photosFor(events);
  return events.flatMap((event) => occurrencesOf(event, from, to, { photos })).sort(byStart);
}

/**
 * The dates still to come at `now`, earliest first: a date in progress counts until its two hours
 * are over. `count` keeps the first few; `eachEventOnce` keeps only each event's next date, so a
 * weekly jam can't fill a list; `artistPhotos` adds the photos of the artists who sent them, for a
 * list that shows them. Looks a year ahead.
 */
export async function loadUpcomingEvents(
  now: Date,
  {
    count,
    eachEventOnce = false,
    artistPhotos = false,
  }: { count?: number; eachEventOnce?: boolean; artistPhotos?: boolean } = {},
): Promise<EventOccurrence[]> {
  const { from, to, notOver } = upcomingWindow(now);
  const limit = eachEventOnce ? 1 : count;

  const events = await listEvents(from, to);
  const photos = artistPhotos ? await photosFor(events) : undefined;
  const upcoming = events
    .flatMap((event) => occurrencesOf(event, notOver, to, { limit, photos }))
    .sort(byStart);
  return count === undefined ? upcoming : upcoming.slice(0, count);
}

/**
 * A venue's dates still to come at `now`, earliest first, for its page (backlog V-3): only events
 * for everyone (VENUE_EVENTS_FILTER), every date of a repeating one, a year ahead as
 * loadUpcomingEvents looks. `count` keeps the first few.
 */
export async function loadVenueEvents(
  now: Date,
  venueId: string,
  { count }: { count?: number } = {},
): Promise<EventOccurrence[]> {
  const { from, to, notOver } = upcomingWindow(now);
  const events = await listEvents(from, to, venueId);
  const upcoming = events
    .flatMap((event) => occurrencesOf(event, notOver, to, { limit: count }))
    .sort(byStart);
  return count === undefined ? upcoming : upcoming.slice(0, count);
}

/**
 * Where the upcoming dates come from at `now`. Sanity is asked the same question all day (from
 * midnight today, less one event's length, for a year), so it's one cache entry a day. The dates
 * that are over (before `notOver`) are dropped afterwards.
 */
function upcomingWindow(now: Date): { from: Date; to: Date; notOver: Date } {
  const { year, month, day } = societyWallClock(now);
  const midnight = societyInstant({ year, month, day, hour: 0, minute: 0 });
  const from = new Date(midnight.getTime() - EVENT_LENGTH_MS);
  const to = societyInstant({ year: year + 1, month, day, hour: 0, minute: 0 });
  const notOver = new Date(Math.max(from.getTime(), now.getTime() - EVENT_LENGTH_MS + 1));
  return { from, to, notOver };
}

/** The events in the window; with `venueId`, only those VENUE_EVENTS_FILTER lets through. */
function listEvents(from: Date, to: Date, venueId?: string): Promise<ListedEvent[]> {
  return listGatedItems<"event", EventContent>("event", EVENT_LIST_CONTENT, {
    filter:
      venueId === undefined
        ? EVENT_WINDOW_FILTER
        : `(${EVENT_WINDOW_FILTER}) && (${VENUE_EVENTS_FILTER})`,
    order: "start asc",
    params: {
      from: from.toISOString(),
      to: to.toISOString(),
      fromDate: isoDate(societyWallClock(from)),
      ...(venueId !== undefined && { venue: venueId }),
    },
  });
}

/** The photos to look for these events' senders in: none are read when no member sent one. */
async function photosFor(events: ListedEvent[]): Promise<Photos | undefined> {
  return events.some((event) => event.content?.sentBy) ? directoryPhotos() : undefined;
}

/**
 * Text to show, or null if blank. A preview's edit markers stay, for click-to-edit, so it isn't
 * trimmed: trim() would cut the markers' U+FEFF characters.
 */
function text(value: unknown): string | null {
  return typeof value === "string" && stegaClean(value).trim() ? value : null;
}

/** A value the site acts on, without a preview's edit markers. */
function clean(value: unknown): unknown {
  return typeof value === "string" ? stegaClean(value).trim() : value;
}

function occurrencesOf(
  event: ListedEvent,
  from: Date,
  to: Date,
  { limit, photos }: { limit?: number; photos?: Photos } = {},
): EventOccurrence[] {
  const { frequency, until } = (event.recurrence ?? {}) as { frequency?: unknown; until?: unknown };
  const schedule = readSchedule(clean(event.start), {
    frequency: clean(frequency),
    until: clean(until),
  });
  if (!schedule) return [];
  const stored = clean(event.category);
  const category = typeof stored === "string" && stored ? stored : null;
  const postedBy: PostedBy = event.postedByMember === true ? "member" : "society";
  const sentBy = clean(event.content?.sentBy);
  const artistPhoto = typeof sentBy === "string" ? photos?.get(sentBy) : undefined;
  const shared = {
    eventId: event._id,
    href: eventPath(event.slug),
    slug: event.slug,
    title: text(event.title) ?? "Untitled event",
    category,
    categoryTitle: category && optionTitle(EVENT_CATEGORIES, category),
    repeats: schedule.repeat?.frequency ?? null,
    membersOnly: event.visibility.audience !== "everyone",
    locked: !event.access.allowed,
    venue: event.access.allowed ? text(event.content?.venue?.name) : null,
    address: event.access.allowed ? text(event.content?.venue?.address) : null,
    priceText: text(event.priceText),
    memberPrice: text(event.memberPrice),
    postedBy,
    ...(artistPhoto && { artistPhoto }),
  };
  return occurrencesBetween(schedule, from, to, limit).map((date) => ({
    ...shared,
    key: `${event._id}@${date.toISOString()}`,
    startsAt: date.toISOString(),
  }));
}

/** Earliest first; dates at the same time by event, so the order never varies. */
function byStart(a: EventOccurrence, b: EventOccurrence): number {
  const first = a.startsAt === b.startsAt ? a.key : a.startsAt;
  const second = a.startsAt === b.startsAt ? b.key : b.startsAt;
  return first < second ? -1 : first > second ? 1 : 0;
}
