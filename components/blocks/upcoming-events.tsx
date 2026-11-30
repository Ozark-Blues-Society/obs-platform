import { connection } from "next/server";
import { eventCardProps } from "@/lib/events/cards";
import { loadUpcomingEvents } from "@/lib/events/load";
import { UpcomingEventsBlock } from "./list-blocks";

/**
 * A page's "Upcoming events" block, filled from the calendar (backlog P-2's lib/events): the next
 * `count` events, soonest first. Like the calendar's Coming up, it lists each event once, at its
 * next date, so a weekly jam can't fill the list. A members-only event shows for everyone with
 * its title and date, marked Members only. Its venue shows only to viewers who may see the event.
 * It reads the request, so render it inside `<Suspense>`.
 */
export async function UpcomingEvents({ heading, count }: { heading: string; count: number }) {
  // Next.js refuses a clock read before the render is at request time.
  await connection();
  const events = await loadUpcomingEvents(new Date(), { count, eachEventOnce: true });
  return <UpcomingEventsBlock heading={heading} events={events.map(eventCardProps)} />;
}
