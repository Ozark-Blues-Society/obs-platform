import type { MetadataRoute } from "next";
import { isPublished } from "@/lib/blog/posts";
import { blogIsShown, leadsToHiddenBlog } from "@/lib/env/blog";
import { BUILT_IN_PAGES } from "@/lib/site/navigation";
import { sitemapListsPages } from "@/lib/site/search-engines";
import { publicOrigin } from "@/lib/site/site-url";
import { listPublicItems } from "@/sanity/content";
import { listVenuePages } from "@/sanity/content/venue-pages";
import { eventPath, pagePath, postPath, venuePath } from "@/sanity/paths";

/** Only items for everyone: GROQ narrows the read, and `access` checks each item again. */
const FOR_EVERYONE = 'visibility.audience == "everyone"';

/**
 * sitemap.xml (backlog P-7): the built-in pages, then the Studio's pages, posts and events that
 * everyone can see, and the pages of the venues those events are at (V-3). Other venues are left
 * out: the list of them is the members' venue directory (decision 0041). Members-only content and
 * drafts are left out, not just their text:
 * listPublicItems reads as a visitor, from published documents only, and an item a visitor can't
 * open is dropped. So is a post whose publishing time hasn't come, and the whole blog while it's
 * hidden (lib/env/blog.ts). Classified listings are left out: each lasts 60 days, and /classifieds
 * lists them. Read at request time, so a page, post or event changed in the Studio is in the
 * copies search engines fetch from a minute later. On the production deploy it's empty until search
 * engines are welcome (sitemapListsPages()).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!sitemapListsPages()) return [];
  const origin = publicOrigin();
  const [pages, posts, events, venues] = await Promise.all([
    listPublicItems("page", "{ _id }", { filter: FOR_EVERYONE }),
    blogIsShown() ? listPublicItems("post", "{ _id }", { filter: FOR_EVERYONE }) : [],
    listPublicItems("event", "{ _id }", { filter: FOR_EVERYONE }),
    listVenuePages(),
  ]);
  const now = new Date();
  const entry = (path: string, updated?: string): MetadataRoute.Sitemap[number] => ({
    url: `${origin}${path}`,
    ...(updated && { lastModified: updated }),
  });
  return [
    ...BUILT_IN_PAGES.filter((path) => !leadsToHiddenBlog(path)).map((path) => entry(path)),
    ...pages
      .filter((page) => page.access.allowed)
      .map((page) => entry(pagePath(page.slug), page._updatedAt)),
    ...posts
      .filter((post) => post.access.allowed && isPublished(post.publishedAt, now))
      .map((post) => entry(postPath(post.slug), post._updatedAt)),
    ...events
      .filter((event) => event.access.allowed)
      .map((event) => entry(eventPath(event.slug), event._updatedAt)),
    ...venues.map((venue) => entry(venuePath(venue.slug), venue.updatedAt)),
  ];
}
