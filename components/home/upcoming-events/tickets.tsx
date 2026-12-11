import Link from "next/link";
import { useId } from "react";
import { SectionHeading } from "@/components/ui/section-heading";
import type { EventCardProps } from "@/lib/events/cards";
import { eventDateParts, eventWeekday } from "@/lib/society-time";
import { EventTags, eventKey, placeAndTime, priceLine, type UpcomingEventsProps } from "./shared";

// Each ticket tears along a dashed line between its brass stub and the details, with a notch at
// each end of the line. The stub is beside the details (5.5rem wide) wherever the ticket is 16rem
// wide or more, as on a phone; in a narrower ticket, as at twice the text size on a phone, it's a
// strip above them (4rem high), and the line and its notches turn with it. The notches are cut
// with a mask, which also cuts anything drawn past the ticket's edge, so the focus outline is
// drawn inside the ticket, in navy: the usual brass outline doesn't show on the brass stub.
const TICKET =
  "relative flex h-full flex-col overflow-hidden rounded-card bg-surface @min-[16rem]:flex-row " +
  "[mask:radial-gradient(circle_at_0_4rem,transparent_0.625rem,var(--color-white)_0.65rem)_left/51%_100%_no-repeat,radial-gradient(circle_at_100%_4rem,transparent_0.625rem,var(--color-white)_0.65rem)_right/51%_100%_no-repeat] " +
  "@min-[16rem]:[mask:radial-gradient(circle_at_5.5rem_0,transparent_0.625rem,var(--color-white)_0.65rem)_top/100%_51%_no-repeat,radial-gradient(circle_at_5.5rem_100%,transparent_0.625rem,var(--color-white)_0.65rem)_bottom/100%_51%_no-repeat]";

const STUB =
  "flex h-16 flex-none items-center justify-center gap-2 border-b-2 border-dashed " +
  "border-primary-dark/35 bg-accent text-primary-dark " +
  "@min-[16rem]:h-auto @min-[16rem]:w-22 @min-[16rem]:flex-col @min-[16rem]:gap-0.5 " +
  "@min-[16rem]:border-r-2 @min-[16rem]:border-b-0 @min-[16rem]:py-4";

const TITLE_LINK =
  "text-ink no-underline after:absolute after:inset-0 after:rounded-card hover:underline " +
  "focus-visible:outline-none focus-visible:after:outline-3 " +
  "focus-visible:after:-outline-offset-3 focus-visible:after:outline-primary-dark";

/**
 * Option A for the home page's section 2 (decision 0024 §3): each event as a concert ticket, its
 * date on a brass stub, on the page's cream.
 */
export function UpcomingEventsTickets({
  title,
  eyebrow,
  action,
  events,
  emptyText,
}: UpcomingEventsProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mx-auto w-full max-w-site px-gutter py-section">
      <SectionHeading id={headingId} eyebrow={eyebrow} title={title} action={action} />
      {emptyText ? (
        <p className="text-muted">{emptyText}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <li
              key={eventKey(event)}
              className="@container drop-shadow-md drop-shadow-primary-dark/15 motion-safe:transition-transform motion-safe:hover:-translate-y-0.5"
            >
              <Ticket {...event} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Ticket(event: EventCardProps) {
  const { iso, month, day, time } = eventDateParts(event.startsAt);
  const prices = priceLine(event);
  return (
    <article className={TICKET}>
      {/* Read as "Sat Dec 19", shown with the day large between the two. */}
      <time dateTime={iso} className={STUB}>
        <span className="text-tag tracking-widest uppercase">{eventWeekday(event.startsAt)}</span>
        <span className="order-2 text-tag tracking-widest uppercase">{month}</span>
        <span className="order-1 font-serif text-[2.5rem] leading-none">{day}</span>
      </time>
      <div className="min-w-0 flex-1 px-4.5 pt-4 pb-4.5">
        <EventTags {...event} className="mb-1.5" />
        <h3>
          <Link href={event.href} className={TITLE_LINK}>
            {event.title}
          </Link>
        </h3>
        <p className="mt-1 text-small text-muted">{placeAndTime(event, time)}</p>
        {prices && <p className="mt-2 text-small font-semibold">{prices}</p>}
      </div>
    </article>
  );
}
