// The home page's events (backlog P-1): one in the hero's Next up panel, and the next few after it
// under Upcoming events. They come from loadUpcomingEvents with eachEventOnce, so a weekly jam is
// listed once, at its next date, as on the calendar's Coming up and in pages' upcoming events
// blocks.
import type { NextUpEvent } from "@/components/home/home-hero";
import type { EventOccurrence } from "./load";

/** How many events Upcoming events shows: one row of three, as in the approved design. */
export const HOME_UPCOMING_COUNT = 3;

/**
 * Splits the upcoming events (each event once, soonest first) between Next up and Upcoming events.
 * Next up is the soonest event that doesn't repeat, as in the approved design, so the weekly jam
 * doesn't hold the hero every week; if every event repeats, it's the soonest of them. Upcoming
 * events are the next `count` others, repeating ones included, so no event shows twice.
 */
export function homeEvents(
  events: readonly EventOccurrence[],
  count = HOME_UPCOMING_COUNT,
): { nextUp?: EventOccurrence; upcoming: EventOccurrence[] } {
  const nextUp = events.find((event) => event.repeats === null) ?? events[0];
  return { nextUp, upcoming: events.filter((event) => event !== nextUp).slice(0, count) };
}

/**
 * The Next up panel's props for one date of an event. The venue comes only if the viewer may see
 * it: for a locked event the panel says the place is for members, as event cards do.
 */
export function nextUpProps(occurrence: EventOccurrence): NextUpEvent {
  return {
    title: occurrence.title,
    href: occurrence.href,
    startsAt: occurrence.startsAt,
    membersOnly: occurrence.membersOnly,
    venue: occurrence.locked ? "Location visible to members" : (occurrence.venue ?? undefined),
  };
}
