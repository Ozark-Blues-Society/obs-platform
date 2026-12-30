// Tells the Studio's Presentation tool which document a site page shows (mainDocuments), and
// where on the site a document appears (locations), so the preview and the editor stay in step.
// A venue's page (backlog V-3) shows the venue.
// The home page's own words and photo (backlog P-1) and the Donate page's words and form (P-6) are
// in Site settings.
import {
  defineDocuments,
  defineLocations,
  type DocumentLocation,
  type PresentationPluginOptions,
} from "sanity/presentation";
import { blogIsShown } from "@/lib/env/blog";
import { DONATE_PATH } from "@/lib/site/navigation";
import { BLOG_PATH, EVENTS_PATH, eventPath, pagePath, postPath, venuePath } from "./paths";

type Selected = { title?: string; slug?: string } | null;

function locations(
  untitled: string,
  path: (slug: string) => string,
  listing?: DocumentLocation,
  /** The field that names the document: a venue has a name instead of a title. */
  titleField: "title" | "name" = "title",
) {
  return defineLocations({
    select: { title: titleField, slug: "slug.current" },
    resolve: (doc: Selected) => ({
      locations: [
        ...(doc?.slug ? [{ title: doc.title || untitled, href: path(doc.slug) }] : []),
        ...(listing ? [listing] : []),
      ],
    }),
  });
}

export const resolve: NonNullable<PresentationPluginOptions["resolve"]> = {
  mainDocuments: defineDocuments([
    { route: "/", filter: `_id == "siteSettings"` },
    { route: DONATE_PATH, filter: `_id == "siteSettings"` },
    { route: `${BLOG_PATH}/:slug`, filter: `_type == "post" && slug.current == $slug` },
    { route: `${EVENTS_PATH}/:slug`, filter: `_type == "event" && slug.current == $slug` },
    { route: venuePath(":slug"), filter: `_type == "venue" && slug.current == $slug` },
    { route: "/:slug", filter: `_type == "page" && slug.current == $slug` },
  ]),
  locations: {
    page: locations("Untitled page", pagePath),
    post: blogIsShown()
      ? locations("Untitled post", postPath, { title: "Blog", href: BLOG_PATH })
      : defineLocations({
          message: "The blog is hidden for now, so posts aren't on the website.",
          tone: "caution",
        }),
    event: locations("Untitled event", eventPath, { title: "Events calendar", href: EVENTS_PATH }),
    venue: locations("Untitled venue", venuePath, undefined, "name"),
    siteSettings: defineLocations({
      locations: [
        { title: "Home page", href: "/" },
        { title: "Donate page", href: DONATE_PATH },
      ],
    }),
  },
};
