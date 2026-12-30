"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId } from "react";
import { ArtistPhoto } from "@/components/artists/artist-photo";
import { Card } from "@/components/ui/card";
import { EventCard } from "@/components/ui/event-card";
import { PillFilters, type PillOption } from "@/components/ui/pill-filters";
import { PostedByMark } from "@/components/ui/posted-by-mark";
import { cx } from "@/lib/cx";
import {
  CATEGORY_FILTERS,
  calendarHref,
  readCalendarChoices,
  type CalendarView,
} from "@/lib/events/calendar-params";
import { eventCardProps } from "@/lib/events/cards";
import type { EventOccurrence } from "@/lib/events/load";
import { POSTED_BY, type PostedBy } from "@/lib/events/posted-by";
import { matchesSearch, searchWords } from "@/lib/events/search";
import { addMonths, monthName } from "@/lib/society-time";
import { CalendarSearch } from "./calendar-search";
import { FeedLinks, type FeedAddress } from "./feed-links";
import { MonthGrid } from "./month-grid";

const VIEWS: readonly PillOption<CalendarView>[] = [
  { value: "month", label: "Month" },
  { value: "list", label: "List" },
];

/** How many events "Coming up" lists. A search lists every one it finds. */
const COMING_UP = 5;

type EventsCalendarProps = {
  /** The month shown, written "2026-11". */
  month: string;
  /** Today on the Society's calendar (YYYY-MM-DD). */
  today: string;
  /** Every event date in the month, earliest first. */
  dates: readonly EventOccurrence[];
  /** Each event's next date, earliest first, for "Coming up". */
  upcoming: readonly EventOccurrence[];
  feed: FeedAddress;
};

/**
 * The events calendar (backlog P-2, the approved concept's Events page): a search box and category
 * filters, a key to who posted each event (decision 0041), the month as a grid or a list with links
 * to the months before and after, "Coming up" and the calendar feed. The search, the category and
 * the view live in the address: the box and the pills change it in the browser, without loading the
 * page again, so a link to the page keeps them, and Back and Forward bring back what the address
 * said. Moving to another month loads that month's events.
 */
export function EventsCalendar(props: EventsCalendarProps) {
  return <EventsCalendarView {...props} search={useSearchParams()} />;
}

/** The calendar for the address's search parameters (`search`): see EventsCalendar. */
export function EventsCalendarView({
  month,
  today,
  dates,
  upcoming,
  feed,
  search,
}: EventsCalendarProps & { search: { get(key: string): string | null } }) {
  const { view, category, query } = readCalendarChoices(search);
  const titleId = useId();
  const words = searchWords(query);
  const matches = (date: EventOccurrence) =>
    (category === "all" || date.category === category) && matchesSearch(date, words);
  const shown = dates.filter(matches);
  const allComingUp = upcoming.filter(matches);
  const comingUp = query ? allComingUp : allComingUp.slice(0, COMING_UP);
  const categoryName = CATEGORY_FILTERS.find((option) => option.value === category)?.label;
  const name = monthName(month);

  return (
    <div className="mx-auto w-full max-w-site px-gutter pt-7 pb-14">
      <CalendarSearch query={query} onSearch={(value) => followInAddress("q", value || null)} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <PillFilters
          label="Event category"
          options={CATEGORY_FILTERS}
          value={category}
          onChange={(value) => followInAddress("category", value === "all" ? null : value)}
        />
        <PillFilters
          label="Show the calendar as"
          options={VIEWS}
          value={view}
          onChange={(value) => followInAddress("view", value === "month" ? null : value)}
        />
      </div>
      <div className="mt-4 mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-small">
        {/* Screen readers announce the counts as they change. */}
        <p role="status" className="min-w-0 wrap-break-word text-muted">
          {`${counted(shown.length, "date")}${category === "all" ? "" : ` (${categoryName})`} in ${name}`}
          {query && ` and ${counted(allComingUp.length, "event")} coming up match “${query}”`}
        </p>
        <ul aria-label="Key" className="flex flex-wrap gap-x-4 gap-y-1">
          {(Object.keys(POSTED_BY) as PostedBy[]).map((postedBy) => (
            <li key={postedBy} className="flex items-center gap-1.5">
              <PostedByMark postedBy={postedBy} className="size-4" />
              Posted by {POSTED_BY[postedBy]}
            </li>
          ))}
        </ul>
      </div>

      {/* One column on a phone, as wide as the page: an auto-sized one would grow with a large text
          size, and the page would scroll sideways. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* A container: below 17.5rem wide, the calendar has its narrow layout (the @max-[17.5rem]
            classes here and in MonthGrid). The longest month's name between the arrows needs about
            16.7rem, and the weekdays' three-letter names about 17.2rem: more than a phone has at a
            large text size, but not at the normal one (21.9rem at 390px). */}
        <section aria-labelledby={titleId} className="@container min-w-0">
          <Card className={cx(view === "month" && "overflow-hidden")}>
            <div className="flex items-center justify-between gap-2 border-b border-line px-4.5 py-3.5 @max-[17.5rem]:flex-wrap">
              <MonthLink
                href={calendarHref(addMonths(month, -1), view, category, query)}
                label={`Previous month, ${monthName(addMonths(month, -1))}`}
              >
                ‹
              </MonthLink>
              {/* In the narrow layout, the name has a line of its own, above the arrows. */}
              <h2
                id={titleId}
                className="text-h3 @max-[17.5rem]:order-first @max-[17.5rem]:basis-full @max-[17.5rem]:text-center"
              >
                {name}
              </h2>
              <MonthLink
                href={calendarHref(addMonths(month, 1), view, category, query)}
                label={`Next month, ${monthName(addMonths(month, 1))}`}
              >
                ›
              </MonthLink>
            </div>
            {view === "month" ? (
              <MonthGrid month={month} labelledBy={titleId} today={today} dates={shown} />
            ) : (
              shown.length > 0 && (
                <ul className="grid gap-3 p-4">
                  {shown.map((date) => (
                    <li key={date.key}>
                      <DateCard date={date} />
                    </li>
                  ))}
                </ul>
              )
            )}
            {shown.length === 0 && (
              <p className="px-4.5 py-4 wrap-break-word text-muted">
                Nothing on the calendar in {name}
                {category === "all" ? "" : ` under ${categoryName}`}
                {query && ` matches “${query}”`}.
              </p>
            )}
          </Card>
        </section>

        <aside aria-labelledby={`${titleId}-coming-up`}>
          <h2 id={`${titleId}-coming-up`} className="text-h3">
            Coming up
          </h2>
          {comingUp.length > 0 ? (
            <ul className="mt-3 grid gap-3">
              {comingUp.map((date) => (
                <li key={date.key}>
                  <DateCard date={date} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 wrap-break-word text-muted">
              {query
                ? `Nothing coming up matches “${query}”.`
                : "Nothing coming up yet. Check back soon."}
            </p>
          )}
          <FeedLinks feed={feed} />
        </aside>
      </div>
    </div>
  );
}

/** One date's card: who posted it and, for an Artist member's gig, the photo of their act. */
function DateCard({ date }: { date: EventOccurrence }) {
  const { postedBy, artistPhoto } = date;
  return (
    <EventCard
      {...eventCardProps(date)}
      postedBy={postedBy}
      photo={artistPhoto && <ArtistPhoto {...artistPhoto} />}
    />
  );
}

/** A number of things: "1 date", "4 dates". */
function counted(count: number, thing: string): string {
  return `${count} ${thing}${count === 1 ? "" : "s"}`;
}

function MonthLink({ href, label, children }: { href: string; label: string; children: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="flex size-8 flex-none items-center justify-center rounded-full border border-line bg-white text-body text-ink no-underline hover:border-line-strong"
    >
      <span aria-hidden="true">{children}</span>
    </Link>
  );
}

/**
 * Puts a choice in the address bar without loading the page again, so a link to it keeps it.
 * Next.js passes the new address to useSearchParams, which shows the choice.
 */
function followInAddress(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  window.history.replaceState(null, "", url);
}
