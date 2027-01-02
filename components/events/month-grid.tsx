import Link from "next/link";
import { LockIcon } from "@/components/ui/lock-icon";
import { PostedByMark } from "@/components/ui/posted-by-mark";
import { cx } from "@/lib/cx";
import type { EventOccurrence } from "@/lib/events/load";
import { calendarWeeks, societyDay } from "@/lib/events/month-grid";
import { POSTED_BY } from "@/lib/events/posted-by";

const WEEKDAYS = [
  ["Sun", "Sunday"],
  ["Mon", "Monday"],
  ["Tue", "Tuesday"],
  ["Wed", "Wednesday"],
  ["Thu", "Thursday"],
  ["Fri", "Friday"],
  ["Sat", "Saturday"],
] as const;

type MonthGridProps = {
  /** The month, written "2026-11". */
  month: string;
  /** The id of the heading that names the month, which names the table too. */
  labelledBy: string;
  /** Today on the Society's calendar (YYYY-MM-DD), marked in the grid. */
  today: string;
  /** The month's event dates to show, earliest first. */
  dates: readonly EventOccurrence[];
};

/**
 * The month view (the approved concept's calendar): a table of the month's weeks, each day with
 * its events as links to their pages. A chip's color and mark say who posted the event (decision
 * 0041), as the calendar's key explains, and members-only events carry a lock. On a phone a chip
 * shrinks to its mark: the concept's colored bars would tell the two apart by color alone. The list
 * beside the grid names the events there.
 *
 * It sits in the calendar's container (events-calendar.tsx). In its narrow layout, as at a large
 * text size on a phone, the weekdays show their first letter and the days lose their side padding,
 * so seven columns still fit.
 */
export function MonthGrid({ month, labelledBy, today, dates }: MonthGridProps) {
  const byDay = new Map<string, EventOccurrence[]>();
  for (const date of dates) {
    const day = societyDay(date.startsAt);
    byDay.set(day, [...(byDay.get(day) ?? []), date]);
  }

  return (
    <table aria-labelledby={labelledBy} className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          {WEEKDAYS.map(([short, long]) => (
            <th
              key={short}
              scope="col"
              className="border-b border-line p-1 text-left text-tag text-muted uppercase sm:p-2"
            >
              <span aria-hidden="true">
                {short[0]}
                <span className="@max-[17.5rem]:hidden">{short.slice(1)}</span>
              </span>
              <span className="sr-only">{long}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {calendarWeeks(month).map((week, row) => (
          <tr key={row}>
            {week.map((day, column) =>
              day ? (
                <td
                  key={day}
                  aria-current={day === today ? "date" : undefined}
                  className="h-16 border-r border-b border-line p-0.75 align-top last:border-r-0 sm:h-24 sm:p-1.5 @max-[17.5rem]:px-px"
                >
                  <span
                    className={cx(
                      "inline-block min-w-6 rounded-full text-center text-small leading-6 font-semibold @max-[17.5rem]:min-w-5 @max-[17.5rem]:text-[0.8125rem]",
                      day === today ? "bg-white text-primary-dark" : "text-muted",
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                  {byDay.has(day) && (
                    // On a phone, a day's marks side by side. From there up, a column that can
                    // shrink, so a long title ends in "…" inside its day.
                    <ul className="mt-0.5 flex flex-wrap gap-0.5 sm:grid sm:grid-cols-1 sm:gap-0.75">
                      {byDay.get(day)!.map((date) => (
                        <li key={date.key} className="min-w-0">
                          <Chip date={date} />
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              ) : (
                <td
                  key={`blank-${column}`}
                  className="border-r border-b border-line bg-canvas last:border-r-0"
                />
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Chip({ date }: { date: EventOccurrence }) {
  // Named in one string: Chrome puts a space between a flex link's parts (", members only"). The
  // tooltip says the same, for a title that's cut off and for the mark.
  const postedBy = `posted by ${POSTED_BY[date.postedBy]}`;
  const name = [date.title, date.membersOnly && "members only", postedBy]
    .filter(Boolean)
    .join(", ");
  return (
    <Link
      href={date.href}
      // A month can hold dozens of chips: prefetching every event page would cost more than it saves.
      prefetch={false}
      title={name}
      aria-label={name}
      className={cx(
        "flex items-center gap-1 rounded-sm text-[0.75rem] leading-tight font-medium tracking-normal whitespace-nowrap no-underline",
        "sm:overflow-hidden sm:px-1 sm:py-0.75",
        date.postedBy === "member"
          ? "text-member sm:bg-member sm:text-primary-dark"
          : "text-society sm:bg-society sm:text-primary-dark",
        // Forced colors drop backgrounds: keep each chip visible as an outline.
        "sm:forced-colors:border sm:forced-colors:border-[LinkText]",
      )}
    >
      <PostedByMark postedBy={date.postedBy} plain className="size-4.5 sm:size-3.5" />
      {date.membersOnly && <LockIcon className="size-3 flex-none max-sm:hidden" />}
      <span className="min-w-0 truncate max-sm:sr-only">{date.title}</span>
    </Link>
  );
}
