import Link from "next/link";
import { useId } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cardClasses } from "@/components/ui/card";
import { cardLinkClasses } from "@/components/ui/card-link";
import { DateBlock } from "@/components/ui/date-block";
import { PostedByKey } from "@/components/ui/posted-by-key";
import { Tag } from "@/components/ui/tag";
import type { EventCardProps } from "@/lib/events/cards";
import { POSTED_BY } from "@/lib/events/posted-by";
import { cx } from "@/lib/cx";
import { eventDateParts } from "@/lib/society-time";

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

/**
 * The home page's section 2, right under the hero (decision 0028): the upcoming events, each as a
 * card with its date on a solid block, with the key to the blocks' colors.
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
    <section aria-labelledby={headingId} className="bg-primary-dark text-white">
      <div className="mx-auto w-full max-w-site px-gutter py-section">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-5 gap-y-3">
          <div>
            {eyebrow && (
              <p className="mb-1.5 text-eyebrow text-accent-light uppercase">{eyebrow}</p>
            )}
            <h2 id={headingId}>{title}</h2>
          </div>
          {action && (
            <ButtonLink href={action.href} variant="ghost" size="sm">
              {action.label} <span aria-hidden="true">&rarr;</span>
            </ButtonLink>
          )}
        </div>
        {emptyText ? (
          <p className="text-muted-on-dark">{emptyText}</p>
        ) : (
          <>
            {events.some((event) => event.postedBy) && (
              <PostedByKey className="text-muted-on-dark" />
            )}
            <ul className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {events.map((event) => (
                <li key={eventKey(event)}>
                  <HomeEventCard {...event} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function HomeEventCard(event: EventCardProps) {
  const { time } = eventDateParts(event.startsAt);
  const prices = priceLine(event);
  return (
    <article className={cx(cardClasses, "relative flex h-full flex-wrap gap-4.5 p-5")}>
      <DateBlock
        startsAt={event.startsAt}
        postedBy={event.postedBy}
        className="w-18 self-start rounded-md py-2.5 text-lg"
      />
      {/* Beside the date, or under it when there isn't room for both, as at a large text size on a
          phone. */}
      <div className="min-w-0 flex-[1_1_9rem]">
        <EventTags {...event} className="mb-2" />
        <h3>
          <Link href={event.href} className={cx(cardLinkClasses, "text-white")}>
            {event.title}
          </Link>
        </h3>
        <p className="mt-1.5 text-small text-muted-on-dark">{placeAndTime(event, time)}</p>
        {prices && <p className="mt-2 text-small font-semibold">{prices}</p>}
        {/* The date's color and mark say it to the eye, with the key above the cards. */}
        {event.postedBy && <p className="sr-only">Posted by {POSTED_BY[event.postedBy]}</p>}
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
