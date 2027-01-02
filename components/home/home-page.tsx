import { draftMode } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SanityImage } from "@/components/blocks/sanity-image";
import { BlogPostCard } from "@/components/blog/blog-post-card";
import { NewsletterBox } from "@/components/newsletter/newsletter-box";
import type { ContentPageItem } from "@/components/templates/content-page";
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
import { PAGE_CONTENT, type PageContent } from "@/lib/pages/blocks";
import { DONATE_PATH, JOIN_PATH } from "@/lib/site/navigation";
import { getGatedItem, listGatedItems } from "@/sanity/content";
import { loadHomePageSettings, type HomePageSettings } from "@/sanity/content/home-page";
import { BLOG_PATH, EVENTS_PATH } from "@/sanity/paths";
import { CardSection } from "./card-section";
import { HomeAbout } from "./home-about";
import { HomeHero } from "./home-hero";
import { HomeSponsors } from "./home-sponsors";
import { HomeUpcomingEvents } from "./home-upcoming-events";
import { MembershipCta } from "./membership-cta";

/** How many posts "From the blog" shows: one row of three, as in the approved design. */
const LATEST_POSTS_COUNT = 3;

/**
 * The home page (backlog P-1), in the approved design (D-4): the hero with its Next up panel, the
 * upcoming events (decision 0028), the About section (decision 0041), the latest posts (while the
 * blog is shown), the newsletter signup box (while MailerLite is connected), the sponsors and the
 * membership band. The words and the photo at the top come from Site settings, and the About
 * section from the page editors chose there; everything else fills itself from the calendar, the
 * blog and the sponsors. Events, posts and the About page are read through sanity/content, so a
 * members-only event or post shows its title and date with a Members only tag, and nothing a
 * visitor may not see. If the events or the posts can't be loaded, their section says so and the
 * rest of the page still shows. It reads the request, so render it inside `<Suspense>`.
 */
export async function HomePage() {
  // Next.js refuses a clock read before the render is at request time.
  await connection();
  const now = new Date();
  const settingsRead = loadHomePageSettings();
  const [settings, aboutPage, events, posts] = await Promise.all([
    settingsRead,
    settingsRead.then(loadAboutPage),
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
        otherActions={[
          { label: "See Upcoming Shows", href: EVENTS_PATH },
          { label: "Donate", href: DONATE_PATH },
        ]}
        nextEvent={nextUp && { ...nextUpProps(nextUp), postedBy: nextUp.postedBy }}
        photo={
          settings.photo && (
            <SanityImage
              photo={settings.photo}
              fill
              // The hero's box is taller than the photo's shape, so the photo is wider than the box.
              sizes="(min-width: 48rem) 59rem, max(100vw, 30rem)"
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
        events={upcoming.map(eventCardProps)}
        emptyText={
          events === null
            ? "The calendar can't be shown right now. Please try again in a few minutes."
            : upcoming.length === 0
              ? `Nothing${nextUp ? " else" : ""} on the calendar yet. Check back soon.`
              : undefined
        }
      />
      <HomeAbout page={aboutPage} sentence={settings.aboutSentence} />
      {/* Between the About section's band and the sponsors', these need their own space above and
          below, unless there's nothing here. */}
      <div className="flex flex-col gap-section py-section empty:hidden">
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
          >
            {posts?.map((post) => (
              <li key={post._id}>
                <BlogPostCard post={post} headingLevel={3} />
              </li>
            ))}
          </CardSection>
        )}
        <NewsletterBox className="mx-auto w-full max-w-site px-gutter" />
      </div>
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

/**
 * The page editors chose for the About section, as this viewer may see it, or null without one or
 * if Sanity couldn't be reached. The same read as the page's own, so they share a cache entry.
 */
async function loadAboutPage({ aboutSlug }: HomePageSettings): Promise<ContentPageItem | null> {
  if (!aboutSlug) return null;
  try {
    return await getGatedItem<"page", PageContent>("page", aboutSlug, PAGE_CONTENT);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the home page's About section failed.", error);
    return null;
  }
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
