// The home page's section 2, right under the hero: the upcoming events. Decision 0024 §3 asks for a
// more stylistic look, and Parker picks one of the options in this folder (tickets, show bill,
// spotlight). Until he does, only /design-preview/home shows them; the home page itself keeps the
// approved card grid. Each option takes the same props, so the one he picks drops into
// components/home/home-page.tsx in place of its CardSection, and the others go.
import { Tag } from "@/components/ui/tag";
import type { EventCardProps } from "@/lib/events/cards";
import { cx } from "@/lib/cx";

export type UpcomingEventsProps = {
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

/** A key for one date of an event: the dates of a repeating event share its page. */
export function eventKey({ href, startsAt }: EventCardProps): string {
  return `${href} ${new Date(startsAt).toISOString()}`;
}

/** "Old Mill Music Hall · 8:00 PM", or the time alone where the viewer may not see the venue. */
export function placeAndTime({ venue }: EventCardProps, time: string): string {
  return [venue, time].filter(Boolean).join(" · ");
}

/** "$15 · Members $10", or "" when the event has no price. */
export function priceLine({ price, memberPrice }: EventCardProps): string {
  return [price, memberPrice && `Members ${memberPrice}`].filter(Boolean).join(" · ");
}

/** An event's tags, as its event card shows them: Members only, its category, Weekly or Monthly. */
export function EventTags({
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
