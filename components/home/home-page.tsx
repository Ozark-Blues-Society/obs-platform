import { draftMode } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SanityImage } from "@/components/blocks/sanity-image";
import { BlogPostCard } from "@/components/blog/blog-post-card";
import {
  POST_LIST_CONTENT,
  POST_LIST_ORDER,
  selectBlogPage,
  type PostListContent,
  type PostListItem,
} from "@/lib/blog/posts";
import { blogIsShown } from "@/lib/env/blog";
import { eventCardProps } from "@/lib/events/cards";
import { homeEvents, nextUpProps } from "@/lib/events/home-events";
import { loadUpcomingEvents, type EventOccurrence } from "@/lib/events/load";
import { LOWEST_DUES } from "@/lib/members/levels";
import { JOIN_PATH } from "@/lib/site/navigation";
import { listGatedItems } from "@/sanity/content";
import { loadHomePageSettings } from "@/sanity/content/home-page";
import { BLOG_PATH, EVENTS_PATH } from "@/sanity/paths";
import { CardSection } from "./card-section";
import { HomeHero } from "./home-hero";
import { HomeSponsors } from "./home-sponsors";
import { HomeUpcomingEvents } from "./home-upcoming-events";
import { MembershipCta } from "./membership-cta";

/** How many posts "From the blog" shows: one row of three, as in the approved design. */
const LATEST_POSTS_COUNT = 3;

/**
 * The home page (backlog P-1), in the approved design (D-4): the hero with its Next up panel, the
 * upcoming events (tickets on a navy stage, decision 0028), the latest posts (while the blog is
 * shown, decision 0041), the sponsors and the membership band. The words and the photo at the top
 * come from Site settings; everything else fills itself from the calendar, the blog and the
 * sponsors. Events and posts are read through sanity/content, so a members-only one shows its title
 * and date with a Members only tag, and nothing a visitor may not see. If the events or the posts
 * can't be loaded, their section says so and the rest of the page still shows. It reads the
 * request, so render it inside `<Suspense>`.
 */
export async function HomePage() {
  // Next.js refuses a clock read before the render is at request time.
  await connection();
  const now = new Date();
  const [settings, events, posts] = await Promise.all([
    loadHomePageSettings(),
    upcomingEvents(now),
    blogIsShown() ? latestPosts(now) : [],
  ]);
  const { nextUp, upcoming } = homeEvents(events ?? []);

  return (
    <>
      <HomeHero
        eyebrow={settings.eyebrow}
        heading={settings.headline}
        intro={settings.intro}
        primaryAction={{ label: "Become a Member", href: JOIN_PATH }}
        secondaryAction={{ label: "See Upcoming Shows", href: EVENTS_PATH }}
        nextEvent={nextUp && nextUpProps(nextUp)}
        photo={
          settings.photo && (
            <SanityImage
              photo={settings.photo}
              fill
              sizes="100vw"
              preload
              className="object-cover"
            />
          )
        }
      />
      <HomeUpcomingEvents
        eyebrow="On the calendar"
        title="Upcoming events"
        action={{ label: "Full calendar", href: EVENTS_PATH }}
        events={upcoming.map((event) => eventCardProps(event))}
        emptyText={
          events === null
            ? "The calendar can't be shown right now. Please try again in a few minutes."
            : upcoming.length === 0
              ? `Nothing${nextUp ? " else" : ""} on the calendar yet. Check back soon.`
              : undefined
        }
      />
      {blogIsShown() && (
        <CardSection
          eyebrow="From the blog"
          title="News, recaps & band spotlights"
          action={{ label: "All posts", href: BLOG_PATH }}
          emptyText={
            posts === null
              ? "The latest posts can't be shown right now. Please try again in a few minutes."
              : posts.length === 0
                ? "No posts yet. Check back soon."
                : undefined
          }
          // Under the events' navy band, the blog needs its own space above.
          className="py-section"
        >
          {posts?.map((post) => (
            <li key={post._id}>
              <BlogPostCard post={post} headingLevel={3} />
            </li>
          ))}
        </CardSection>
      )}
      <Suspense fallback={null}>
        <HomeSponsors />
      </Suspense>
      <MembershipCta
        heading={`Membership starts at ${LOWEST_DUES} a year.`}
        text={settings.membershipText}
        action={{ label: "See membership benefits", href: JOIN_PATH }}
      />
    </>
  );
}

/** Every upcoming event, each once, soonest first, or null if Sanity couldn't be reached. */
async function upcomingEvents(now: Date): Promise<EventOccurrence[] | null> {
  try {
    return await loadUpcomingEvents(now, { eachEventOnce: true });
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the home page's upcoming events failed.", error);
    return null;
  }
}

/**
 * The latest posts that are out, as the blog lists them (a preview shows scheduled ones too), or
 * null if Sanity couldn't be reached. The same read as the blog's, so they share a cache entry.
 */
async function latestPosts(now: Date): Promise<PostListItem[] | null> {
  try {
    const [posts, { isEnabled: preview }] = await Promise.all([
      listGatedItems<"post", PostListContent>("post", POST_LIST_CONTENT, {
        order: POST_LIST_ORDER,
      }),
      draftMode(),
    ]);
    const { posts: firstPage } = selectBlogPage(posts, { category: null, page: 1, now, preview });
    return firstPage.slice(0, LATEST_POSTS_COUNT);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the home page's latest posts failed.", error);
    return null;
  }
}
