import Link from "next/link";
import { useId } from "react";
import { ButtonLink } from "@/components/ui/button";
import type { EventCardProps } from "@/lib/events/cards";
import { eventDateParts, eventWeekday } from "@/lib/society-time";
import { EventTags, eventKey, placeAndTime, priceLine, type UpcomingEventsProps } from "./shared";

// A row has the date, a brass rule, then the details; in a row 36rem wide or more (a computer),
// the price stands at the right of them. Under 16rem, as at twice the text size on a phone, the
// date goes on a line of its own above the details.
const ROW =
  "relative grid grid-cols-1 gap-x-5 gap-y-2 px-1 py-5 hover:bg-canvas " +
  "@min-[16rem]:grid-cols-[4.5rem_minmax(0,1fr)]";

const TITLE_LINK =
  "text-ink no-underline after:absolute after:inset-0 hover:underline " +
  "focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 " +
  "focus-visible:after:outline-focus";

/**
 * Option B for the home page's section 2 (decision 0024 §3): the events as a show bill, a list in
 * large type with big serif dates, on a paper band with the heading beside it on a computer.
 */
export function UpcomingEventsShowBill({
  title,
  eyebrow,
  action,
  events,
  emptyText,
}: UpcomingEventsProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="border-y border-line bg-surface">
      <div className="mx-auto grid w-full max-w-site grid-cols-1 gap-x-14 gap-y-6 px-gutter py-section lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div>
          {eyebrow && <p className="text-eyebrow text-accent-dark uppercase">{eyebrow}</p>}
          <h2 id={headingId} className="mt-1 text-h1">
            {title}
          </h2>
          <div aria-hidden="true" className="mt-4 h-1 w-14 rounded-full bg-accent" />
          {action && (
            <ButtonLink href={action.href} variant="dark" size="sm" className="mt-6">
              {action.label} <span aria-hidden="true">&rarr;</span>
            </ButtonLink>
          )}
        </div>
        {emptyText ? (
          <p className="text-muted lg:pt-4">{emptyText}</p>
        ) : (
          <ul className="border-t-2 border-primary">
            {events.map((event) => (
              <li key={eventKey(event)} className="@container border-b border-line">
                <BillRow {...event} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function BillRow(event: EventCardProps) {
  const { iso, month, day, time } = eventDateParts(event.startsAt);
  const prices = priceLine(event);
  return (
    <article className={ROW}>
      {/* Read as "Sat Dec 19", shown with the day large between the two. */}
      <time
        dateTime={iso}
        className="flex items-baseline gap-2 text-primary @min-[16rem]:flex-col @min-[16rem]:items-center @min-[16rem]:gap-1"
      >
        <span className="text-eyebrow text-accent-dark uppercase">
          {eventWeekday(event.startsAt)}
        </span>
        <span className="order-2 text-eyebrow text-accent-dark uppercase">{month}</span>
        <span className="order-1 font-serif text-[3.25rem] leading-[0.9]">{day}</span>
      </time>
      <div className="min-w-0 @min-[16rem]:border-l-2 @min-[16rem]:border-accent @min-[16rem]:pl-5 @min-[36rem]:flex @min-[36rem]:items-center @min-[36rem]:gap-6">
        <div className="min-w-0 @min-[36rem]:flex-1">
          <EventTags {...event} className="mb-1.5" />
          <h3 className="@min-[36rem]:text-2xl">
            <Link href={event.href} className={TITLE_LINK}>
              {event.title}
            </Link>
          </h3>
          <p className="mt-1 text-small text-muted">{placeAndTime(event, time)}</p>
        </div>
        {prices && (
          <p className="mt-2 text-small font-semibold @min-[36rem]:mt-0 @min-[36rem]:max-w-44 @min-[36rem]:flex-none @min-[36rem]:text-right">
            {prices}
          </p>
        )}
      </div>
    </article>
  );
}
