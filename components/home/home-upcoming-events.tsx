import Link from "next/link";
import { useId } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Tag } from "@/components/ui/tag";
import type { EventCardProps } from "@/lib/events/cards";
import { cx } from "@/lib/cx";
import { eventDateParts, eventWeekday } from "@/lib/society-time";

type HomeUpcomingEventsProps = {
  /** The section's level-2 heading: "Upcoming events". */
  title: string;
  /** A short label above the heading: "On the calendar". */
  eyebrow?: string;
  /** The link to everything: "Full calendar". */
  action?: { label: string; href: string };
  /** The events, soonest first, with what the viewer may see (lib/events/cards.ts). */
  events: EventCardProps[];
  /** Shown instead of the events when there are none, or they couldn't be loaded. */
  emptyText?: string;
};

// Text right on the stage (the eyebrow, the heading, the empty text) keeps AA contrast under the
// lights. At worst, where the glow (12%) and a beam (18%) are both at their brightest, the navy has
// 27.8% of accent-light over it: white is 6.86:1 there, accent-light 4.77:1 and muted-on-dark
// 4.78:1. Axe can't measure text over the lights, so e2e/home.spec.ts measures it on the page. The
// usual brass focus outline is 1.85:1 there, so the Full calendar button takes an accent-light one.
const FOCUS_ON_STAGE = "focus-visible:outline-accent-light";

// A focused ticket also gets that outline around it, on the stage: the navy one inside it hardly
// shows next to the stage's navy. It goes on the ticket's list item, which has no mask to cut it.
const FOCUS_RING_ON_STAGE =
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 " +
  "has-[:focus-visible]:outline-accent-light";

// Each ticket tears along a dashed line between its brass stub and the details, with a notch at
// each end of the line. The stub is beside the details (5.5rem wide) wherever the ticket is 16rem
// wide or more, as on a phone; in a narrower ticket, as at twice the text size on a phone, it's a
// strip above them (4rem high), and the line and its notches turn with it. The notches are cut
// with a mask, which also cuts anything drawn past the ticket's edge, so the focus outline is
// drawn inside the ticket, in navy: the usual brass outline doesn't show on the brass stub. The
// ticket is paper, so its text takes the page's colors, not the stage's.
const TICKET =
  "relative flex h-full flex-col overflow-hidden rounded-card bg-surface text-ink " +
  "@min-[16rem]:flex-row " +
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
 * The home page's section 2, right under the hero (decision 0028): the upcoming events, each as a
 * concert ticket with its date on a brass stub, on a navy stage under soft lights that carries the
 * hero's look on.
 */
export function HomeUpcomingEvents({
  title,
  eyebrow,
  action,
  events,
  emptyText,
}: HomeUpcomingEventsProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="relative isolate overflow-hidden bg-primary text-white"
    >
      <StageLights />
      <div className="mx-auto w-full max-w-site px-gutter py-section">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            {eyebrow && <p className="text-eyebrow text-accent-light uppercase">{eyebrow}</p>}
            <h2 id={headingId}>{title}</h2>
          </div>
          {action && (
            <ButtonLink href={action.href} size="sm" className={FOCUS_ON_STAGE}>
              {action.label} <span aria-hidden="true">&rarr;</span>
            </ButtonLink>
          )}
        </div>
        {emptyText ? (
          <p className="text-muted-on-dark">{emptyText}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((event) => (
              <li
                key={eventKey(event)}
                className={cx(
                  "@container rounded-card drop-shadow-lg drop-shadow-primary-dark/50",
                  "motion-safe:transition-transform motion-safe:hover:-translate-y-0.5",
                  FOCUS_RING_ON_STAGE,
                )}
              >
                <Ticket {...event} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * A glow from above, and on a computer two beams that fade out before they could cross (where they
 * would add up), with the stage's edge darker below. Decoration only.
 */
function StageLights() {
  const beam =
    "absolute -top-6 hidden h-[115%] w-88 origin-top -translate-x-1/2 bg-linear-to-b from-accent-light/18 via-accent-light/6 via-35% to-transparent to-70% blur-lg md:block [clip-path:polygon(45%_0,55%_0,100%_100%,0_100%)]";
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute inset-0 bg-radial-[ellipse_75%_65%_at_50%_0%] from-accent-light/12 to-transparent" />
      <div className={`${beam} left-[20%] -rotate-15`} />
      <div className={`${beam} left-[80%] rotate-15`} />
      <div className="absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-primary-dark/70 to-transparent" />
    </div>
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

/** An event's tags, as its event card shows them: Members only, its category, Weekly or Monthly. */
function EventTags({
  membersOnly,
  category,
  repeats,
  className,
}: Pick<EventCardProps, "membersOnly" | "category" | "repeats"> & { className?: string }) {
  if (!membersOnly && !category && !repeats) return null;
  return (
    <p className={cx("flex flex-wrap gap-1", className)}>
      {membersOnly && <Tag tone="accent">Members only</Tag>}
      {category && <Tag>{category}</Tag>}
      {repeats && <Tag tone="muted">{repeats === "weekly" ? "Weekly" : "Monthly"}</Tag>}
    </p>
  );
}

/** A key for one date of an event: the dates of a repeating event share its page. */
function eventKey({ href, startsAt }: EventCardProps): string {
  return `${href} ${new Date(startsAt).toISOString()}`;
}

/** "Old Mill Music Hall · 8:00 PM", or the time alone where the viewer may not see the venue. */
function placeAndTime({ venue }: EventCardProps, time: string): string {
  return [venue, time].filter(Boolean).join(" · ");
}

/** "$15 · Members $10", or "" when the event has no price. */
function priceLine({ price, memberPrice }: EventCardProps): string {
  return [price, memberPrice && `Members ${memberPrice}`].filter(Boolean).join(" · ");
}
