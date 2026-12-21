import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { NOT_FOUND_TITLE } from "@/components/layout/not-found-content";
import { PageHeader } from "@/components/layout/page-header";
import { PageLoading } from "@/components/layout/page-loading";
import { EventCard } from "@/components/ui/event-card";
import { VenueDetails } from "@/components/venues/venue-details";
import { eventCardProps } from "@/lib/events/cards";
import { loadVenueEvents } from "@/lib/events/load";
import { getVenueDetails } from "@/sanity/content/directory";
import { getVenue } from "@/sanity/content/venue-pages";
import { EVENTS_PATH } from "@/sanity/paths";

// A venue's page (backlog V-3, decision 0030, docs/design/venue-director-events.md): the venue's
// section of the site, where the events its directors send will show. Its name, address and map
// link, the details from its Directory entry that everyone may see (capacity, how it pays, notes),
// and its upcoming events.
//
// Never a booking contact: getVenueDetails doesn't select it, for anyone. Never a members-only
// event either, even for members who may see it: only members may know where one happens, so the
// list takes events for everyone only (lib/events/load.ts VENUE_EVENTS_FILTER). Venues are public,
// so the page is the same for everyone. It reads the day's events, so it renders at request time.

/** Web addresses as the Studio makes them (sanity/schemas/validation.ts slugRule). */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** How many dates the page lists: a month of shows every night fits. The calendar has the rest. */
const DATES_SHOWN = 30;

// One read per request, shared by the metadata and the page. An address no venue could have isn't
// sent to Sanity at all.
const loadVenue = cache(async (slug: string) => (SLUG.test(slug) ? getVenue(slug) : null));

export async function generateMetadata({ params }: PageProps<"/venues/[slug]">): Promise<Metadata> {
  const venue = await loadVenue((await params).slug);
  if (!venue) return { title: NOT_FOUND_TITLE };
  // In a preview the text carries edit markers.
  const name = stegaClean(venue.name).trim();
  const address = venue.address ? oneLine(stegaClean(venue.address)) : "";
  return {
    title: `${name} · Ozark Blues Society`,
    description: `Blues shows, jams and events coming up at ${name}${address ? `, ${address}` : ""}, and how to find it.`,
  };
}

export default function VenuePage({ params }: PageProps<"/venues/[slug]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Venue params={params} />
    </Suspense>
  );
}

async function Venue({ params }: Pick<PageProps<"/venues/[slug]">, "params">) {
  const venue = await loadVenue((await params).slug);
  if (!venue) notFound();
  // getVenue waited for the request, so the clock can be read.
  const now = new Date();
  const [details, dates] = await Promise.all([
    getVenueDetails(venue.id),
    // One more than shown, to tell whether there are more.
    loadVenueEvents(now, venue.id, { count: DATES_SHOWN + 1 }),
  ]);
  const shown = dates.slice(0, DATES_SHOWN);

  return (
    <>
      <PageHeader title={venue.name} eyebrow="Venue" />
      <div className="mx-auto grid w-full max-w-site gap-8 px-gutter py-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        {/* First on a phone; beside the events on a computer, as on an event's page. */}
        <div className="lg:col-start-2 lg:row-start-1">
          <VenueDetails
            address={venue.address}
            mapUrl={venue.mapUrl}
            capacity={details?.capacity}
            pay={details?.pay}
            notes={details?.notes}
          />
        </div>
        <section aria-labelledby="venue-events" className="min-w-0 lg:col-start-1 lg:row-start-1">
          <h2 id="venue-events">Upcoming events</h2>
          {shown.length > 0 ? (
            <ul className="mt-4 grid gap-3">
              {shown.map((date) => (
                <li key={date.key}>
                  {/* Every event here is at this venue, so the cards leave its name out. */}
                  <EventCard {...eventCardProps(date)} venue={undefined} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-muted">Nothing on the calendar here yet. Check back soon.</p>
          )}
          <p className="mt-8">
            {dates.length > DATES_SHOWN && <>These are the next {DATES_SHOWN} dates. </>}
            <Link href={EVENTS_PATH}>See the full calendar</Link>
          </p>
        </section>
      </div>
    </>
  );
}

/** An address typed on several lines, as one line: "12 Main Street, Eureka Springs". */
function oneLine(text: string): string {
  return text
    .split(/\s*\n\s*/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(", ");
}
