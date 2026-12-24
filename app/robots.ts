import type { MetadataRoute } from "next";
import { welcomesSearchEngines } from "@/lib/site/search-engines";
import { publicOrigin } from "@/lib/site/site-url";

/**
 * What the production site asks search engines to leave alone: pages behind a sign-in, the Studio,
 * the site's own API and links, the Join page's thank-you, and the calendar's months, whose ‹ and ›
 * links go on without end (op-bas.5). /events itself and each event's page stay open. A month
 * link's query always starts with month= (calendarHref), and the rule leaves out `*` because some
 * crawlers' parsers don't read it.
 */
export const KEEP_OUT = [
  "/account",
  "/admin",
  "/api/",
  "/auth/",
  "/events?month=",
  "/files/",
  "/join/thanks",
  "/studio",
];

/**
 * robots.txt (backlog P-7). Only the production deploy, once SITE_URL is set and
 * ALLOW_SEARCH_ENGINES is on, lets search engines in and points them to the sitemap; every other
 * copy of the site turns them all away (lib/site/search-engines.ts).
 */
export default function robots(): MetadataRoute.Robots {
  if (!welcomesSearchEngines()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", disallow: KEEP_OUT },
    sitemap: `${publicOrigin()}/sitemap.xml`,
  };
}
