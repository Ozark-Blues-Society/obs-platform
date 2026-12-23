import "server-only";
import { buildInfo } from "@/lib/env/server";

/**
 * Whether search engines may crawl and list this copy of the site. All three must hold:
 * - it's the production deploy (the `main` branch on Netlify);
 * - SITE_URL says the site's address, which the sitemap and the share links use;
 * - ALLOW_SEARCH_ENGINES is "true". It's off unless someone sets it, on launch day: until then the
 *   production deploy is the test site, at a temporary address (decision 0036).
 *
 * Everywhere else, the develop deploy included, robots.txt turns them all away (app/robots.ts): its
 * address stays out of search results (decision 0017), and their visits don't use up Netlify's
 * monthly allowance. Anything else that invites them asks here first. No page has a canonical link
 * (rel="canonical") today; one that gets one must ask too.
 *
 * All three are as the site was built (buildInfo()): Netlify's CONTEXT, or Vercel's VERCEL_ENV on
 * the fallback host, SITE_URL and ALLOW_SEARCH_ENGINES. A build on this machine is never production.
 */
export function welcomesSearchEngines(): boolean {
  const { deployContext, siteOrigin, searchEnginesAllowed } = buildInfo();
  return deployContext === "production" && siteOrigin !== "" && searchEnginesAllowed;
}

/**
 * Whether sitemap.xml lists the site's pages. The production deploy's stays empty until search
 * engines are welcome. Any other copy lists its pages, so they can be checked there (the end-to-end
 * tests do): its robots.txt turns search engines away whatever ALLOW_SEARCH_ENGINES says.
 */
export function sitemapListsPages(): boolean {
  return buildInfo().deployContext !== "production" || welcomesSearchEngines();
}
