import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { Prose } from "@/components/blocks/prose";
import { RichText } from "@/components/blocks/rich-text";
import { SanityImage } from "@/components/blocks/sanity-image";
import { EventDetails, type EventVenue } from "@/components/events/event-details";
import { TicketPrices } from "@/components/events/ticket-prices";
import { NOT_FOUND_TITLE } from "@/components/layout/not-found-content";
import { PageHeader } from "@/components/layout/page-header";
import { PageLoading } from "@/components/layout/page-loading";
import { MemberFiles, type MemberFileLink } from "@/components/members/member-files";
import { MembersOnlyLock } from "@/components/members/members-only-lock";
import { Tag } from "@/components/ui/tag";
import { cx } from "@/lib/cx";
import { repeatText } from "@/lib/events/describe";
import { readSchedule, upcomingOccurrences } from "@/lib/events/occurrences";
import { activeLevel } from "@/lib/members/access";
import { getViewer } from "@/lib/members/viewer";
import { blockPhoto, richTextBody } from "@/lib/pages/blocks";
import { sharePhoto } from "@/lib/site/share";
import { eventTicketSale } from "@/lib/zeffy/ticket-sale-link";
import { getGatedItem } from "@/sanity/content";
import { EVENTS_PATH, eventPath, venuePath } from "@/sanity/paths";
import { EVENT_CATEGORIES, optionTitle } from "@/sanity/schemas/options";

// An event's page (backlog P-2): its photo, what, when, where and what it costs, the description
// and "Add to calendar", plus "Buy tickets" and the ticket prices when the event links a ticket
// sale on Zeffy (Z-3). A members-only event shows a viewer who may not see it the title, the date,
// the photo and the prices the editor wrote, as the approved concept does, with a lock instead of
// the place, the description and the ticket sale.
//
// The event is read through sanity/content, which leaves the venue, the description, the files and
// the ticket sale out of Sanity's answer for a viewer who may not see them, so they never reach
// this page, its HTML or its RSC payload, and Zeffy is never asked for their prices. It reads the
// session, so everything below the layout renders at request time.

/**
 * The members-only fields. Venues can be dereferenced freely (sanity/content). The venue's web
 * address links its name to the venue's page (V-3), which lists only events for everyone.
 */
const EVENT_CONTENT =
  '{ body, "venue": venue->{ name, address, mapUrl, "slug": slug.current }, memberFiles[]{ title, fileId }, zeffyCampaign{ url, campaignId } }';

type EventContent = {
  body?: unknown;
  venue?: { name?: string; address?: string; mapUrl?: string; slug?: string } | null;
  memberFiles?: MemberFileLink[];
  zeffyCampaign?: { url?: string; campaignId?: string } | null;
};

/** Web addresses as the Studio makes them (sanity/schemas/validation.ts slugRule). */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** How many of a repeating event's dates the page lists. */
const NEXT_DATES = 4;

// One read per request, shared by the metadata and the page. An address no event could have isn't
// sent to Sanity at all.
const loadEvent = cache(async (slug: string) =>
  SLUG.test(slug) ? getGatedItem<"event", EventContent>("event", slug, EVENT_CONTENT) : null,
);

export async function generateMetadata({ params }: PageProps<"/events/[slug]">): Promise<Metadata> {
  const event = await loadEvent((await params).slug);
  if (!event) return { title: NOT_FOUND_TITLE };
  // The title is public, like the page header that shows it. In a preview it carries edit markers.
  const title = event.title ? stegaClean(event.title).trim() : "";
  // A link to it shows the event's photo, which is public even on a members-only event.
  return { title: `${title || "Events"} · Ozark Blues Society`, ...sharePhoto(event.image) };
}

export default function EventPage({ params }: PageProps<"/events/[slug]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Event params={params} />
    </Suspense>
  );
}

async function Event({ params }: Pick<PageProps<"/events/[slug]">, "params">) {
  const { slug } = await params;
  const event = await loadEvent(slug);
  if (!event) notFound();
  const recurrence = (event.recurrence ?? {}) as { frequency?: unknown; until?: unknown };
  const schedule = readSchedule(clean(event.start), {
    frequency: clean(recurrence.frequency),
    until: clean(recurrence.until),
  });
  // Only a draft can lack a start.
  if (!schedule) notFound();

  const now = new Date();
  const viewer = await getViewer();
  const next = upcomingOccurrences(schedule, now, NEXT_DATES).map((date) => date.toISOString());
  const repeats = repeatText(schedule);
  const { access, content } = event;
  const allowed = access.allowed && content !== null;
  const category = optionTitle(EVENT_CATEGORIES, clean(event.category) as string);
  const ticketSale = allowed
    ? eventTicketSale(clean(content.zeffyCampaign?.url), clean(content.zeffyCampaign?.campaignId))
    : null;
  // Public, like the title: every viewer gets the photo.
  const photo = blockPhoto(event.image);
  const body = allowed ? richTextBody(content.body) : [];

  return (
    <>
      <PageHeader title={event.title || "Untitled event"} eyebrow={category}>
        {event.visibility.audience !== "everyone" && (
          <Tag tone="accent" className="mt-3">
            Members only
          </Tag>
        )}
      </PageHeader>
      <div
        className={cx(
          "mx-auto grid w-full max-w-site gap-8 px-gutter py-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start",
          // On a computer the photo sits over the description, beside the details. The second row
          // takes whatever more the details need, so the first stays as tall as the photo.
          photo && "lg:grid-rows-[auto_1fr]",
        )}
      >
        {photo && (
          // The page opens with it, as the concept's event page does: first on a phone. As wide as
          // a post's cover photo and the page templates' photo block.
          <div className="relative aspect-video max-w-3xl overflow-hidden rounded-card bg-muted-soft lg:col-start-1 lg:row-start-1">
            <SanityImage
              photo={photo}
              fill
              preload
              sizes="(min-width: 50.5rem) 48rem, 100vw"
              className="object-cover"
            />
          </div>
        )}
        <div className={cx("lg:col-start-2", photo ? "lg:row-[1/span_2]" : "lg:row-start-1")}>
          <EventDetails
            startsAt={schedule.start.toISOString()}
            repeats={
              repeats ? { text: repeats, until: schedule.repeat?.until ?? null, next } : null
            }
            over={next.length === 0}
            locked={!allowed}
            venue={allowed ? venueOf(content.venue) : null}
            price={event.priceText}
            memberPrice={event.memberPrice}
            member={activeLevel(viewer, now) !== null}
            calendarHref={allowed ? `${eventPath(slug)}/calendar.ics` : null}
            ticketsHref={ticketSale?.url ?? null}
            ticketPrices={
              ticketSale?.campaignId && (
                <Suspense fallback={null}>
                  <TicketPrices campaignId={ticketSale.campaignId} now={now} />
                </Suspense>
              )
            }
          />
        </div>
        <div className={cx("min-w-0 lg:col-start-1", photo ? "lg:row-start-2" : "lg:row-start-1")}>
          {allowed ? (
            <article className="grid max-w-prose gap-4">
              {body.length > 0 && (
                <Prose>
                  <RichText value={body} />
                </Prose>
              )}
              <MemberFiles files={content.memberFiles} />
            </article>
          ) : (
            !access.allowed && (
              <MembersOnlyLock
                reason={access.reason}
                visibility={event.visibility}
                thing="event"
                returnTo={eventPath(slug)}
              />
            )
          )}
          <p className="mt-8">
            <Link href={EVENTS_PATH}>See the full calendar</Link>
          </p>
        </div>
      </div>
    </>
  );
}

/** A value the page acts on, without a preview's edit markers. */
function clean(value: unknown): unknown {
  return typeof value === "string" ? stegaClean(value).trim() : value;
}

function venueOf(venue: EventContent["venue"]): EventVenue | null {
  const name = typeof venue?.name === "string" && stegaClean(venue.name).trim() ? venue.name : "";
  if (!name) return null;
  const slug = clean(venue?.slug);
  return {
    name,
    address: venue?.address ?? null,
    mapUrl: clean(venue?.mapUrl) as string | null,
    href: typeof slug === "string" && slug ? venuePath(slug) : null,
  };
}
