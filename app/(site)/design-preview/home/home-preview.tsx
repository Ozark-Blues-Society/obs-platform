import { CardSection } from "@/components/home/card-section";
import { HomeHero } from "@/components/home/home-hero";
import { MembershipCta } from "@/components/home/membership-cta";
import { SponsorBand } from "@/components/home/sponsor-band";
import { UpcomingEventsShowBill } from "@/components/home/upcoming-events/show-bill";
import { UpcomingEventsSpotlight } from "@/components/home/upcoming-events/spotlight";
import { UpcomingEventsTickets } from "@/components/home/upcoming-events/tickets";
import { EventCard } from "@/components/ui/event-card";
import { PostCard } from "@/components/ui/post-card";
import { JOIN_PATH } from "@/lib/site/navigation";
import { BLOG_PATH, EVENTS_PATH } from "@/sanity/paths";
import { PreviewBar } from "../preview-bar";
import {
  FEATURED_SPONSOR,
  LATEST_POSTS,
  LOWEST_DUES,
  NEXT_EVENT,
  PHOTOS,
  SPONSORS,
  UPCOMING_EVENTS,
} from "../sample-content";
import { SamplePhoto, bandSponsor } from "../sample-images";
import type { Section2Option } from "./section-2-options";

/** The options for section 2 (decision 0024 §3), by the letter Parker picks them by. */
const SECTION_2_LOOKS = {
  a: UpcomingEventsTickets,
  b: UpcomingEventsShowBill,
  c: UpcomingEventsSpotlight,
};

/**
 * The home page's design with sample content (P-1 builds the real one from the Studio), with
 * section 2 as approved or as one of the options for it.
 */
export function HomePreview({ section2 }: { section2: Section2Option }) {
  const Look = section2 === "approved" ? null : SECTION_2_LOOKS[section2];
  return (
    <>
      <PreviewBar current="home" homeSection2={section2} />
      <HomeHero
        eyebrow="Since 19XX · A community nonprofit"
        heading="Live music, local players, and the people who keep the blues alive."
        intro="Concerts, jams, workshops, and a home for Ozarks musicians. Become a member and get discounts, members-only events, and first word on everything we do."
        primaryAction={{ label: "Become a Member", href: JOIN_PATH }}
        secondaryAction={{ label: "See Upcoming Shows", href: EVENTS_PATH }}
        nextEvent={NEXT_EVENT}
        photo={<SamplePhoto src={PHOTOS.trioOnStage} sizes="100vw" preload />}
      />
      {Look ? (
        <Look
          eyebrow="On the calendar"
          title="Upcoming events"
          action={{ label: "Full calendar", href: EVENTS_PATH }}
          events={UPCOMING_EVENTS}
        />
      ) : (
        <CardSection
          eyebrow="On the calendar"
          title="Upcoming events"
          action={{ label: "Full calendar", href: EVENTS_PATH }}
          className="py-section"
        >
          {UPCOMING_EVENTS.map((event) => (
            <li key={event.href}>
              <EventCard {...event} />
            </li>
          ))}
        </CardSection>
      )}
      <CardSection
        eyebrow="From the blog"
        title="News, recaps & band spotlights"
        action={{ label: "All posts", href: BLOG_PATH }}
        // Under a band of its own color (options B and C), the blog needs its own space above.
        className={section2 === "b" || section2 === "c" ? "py-section" : "pb-section"}
      >
        {LATEST_POSTS.map(({ cover, ...post }) => (
          <li key={post.href}>
            <PostCard
              {...post}
              cover={
                <SamplePhoto
                  src={cover}
                  sizes="(min-width: 72.5rem) 17rem, (min-width: 40rem) 50vw, 100vw"
                />
              }
            />
          </li>
        ))}
      </CardSection>
      <SponsorBand featured={FEATURED_SPONSOR} sponsors={SPONSORS.map(bandSponsor)} />
      <MembershipCta
        heading={`Membership starts at ${LOWEST_DUES} a year.`}
        text="Members-only events, the monthly newsletter, merchandise discounts, giveaways and more."
        action={{ label: "See membership benefits", href: JOIN_PATH }}
      />
    </>
  );
}
