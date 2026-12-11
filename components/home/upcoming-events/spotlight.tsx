import Link from "next/link";
import { useId } from "react";
import { ButtonLink } from "@/components/ui/button";
import type { EventCardProps } from "@/lib/events/cards";
import { eventDateParts, eventWeekday } from "@/lib/society-time";
import { EventTags, eventKey, priceLine, type UpcomingEventsProps } from "./shared";

// Over the stage lights, every text color here keeps AA contrast. At worst, where the glow (12%)
// and a beam (18%) are both at their brightest, the navy has 27.8% of accent-light over it: white
// is 6.87:1 there, accent-light 4.77:1 and muted-on-dark 4.78:1. Axe can't measure text over the
// lights. The usual brass focus outline falls under 3:1 there, so the links and the button take an
// accent-light one.
const FOCUS_ON_STAGE = "focus-visible:outline-accent-light";

const TITLE_LINK =
  "text-white no-underline after:absolute after:inset-0 after:rounded-panel hover:underline " +
  "focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 " +
  "focus-visible:after:outline-accent-light";

/**
 * Option C for the home page's section 2 (decision 0024 §3): a navy stage under two soft beams of
 * light, with each event in a panel like the hero's "Next up", so the hero's look carries on.
 */
export function UpcomingEventsSpotlight({
  title,
  eyebrow,
  action,
  events,
  emptyText,
}: UpcomingEventsProps) {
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
          <ul className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {events.map((event) => (
              <li key={eventKey(event)}>
                <Panel {...event} />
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

function Panel(event: EventCardProps) {
  const { iso, month, day, time } = eventDateParts(event.startsAt);
  const prices = priceLine(event);
  return (
    <article className="relative h-full rounded-panel border border-accent-light/35 bg-primary-dark/75 p-5.5">
      <p className="text-eyebrow text-accent-light uppercase">
        {eventWeekday(event.startsAt)} · {time}
      </p>
      {/* As in the hero's "Next up": the name beside the date, or under it without room. */}
      <div className="mt-3 flex flex-wrap items-start gap-4">
        <time
          dateTime={iso}
          className="flex flex-none flex-col font-serif text-[2.75rem] leading-none text-accent-light"
        >
          <span>{month}</span>
          <span>{day}</span>
        </time>
        <div className="min-w-0 flex-[1_1_8rem]">
          <EventTags {...event} className="mb-1.5" />
          <h3>
            <Link href={event.href} className={TITLE_LINK}>
              {event.title}
            </Link>
          </h3>
          {event.venue && <p className="mt-1 text-small text-muted-on-dark">{event.venue}</p>}
          {prices && <p className="mt-2 text-small font-semibold">{prices}</p>}
        </div>
      </div>
    </article>
  );
}
