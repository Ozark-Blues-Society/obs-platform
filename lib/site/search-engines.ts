import "server-only";
import { buildInfo } from "@/lib/env/server";

/**
 * Whether search engines may crawl and list this copy of the site: only the production deploy (the
 * `main` branch on Netlify), and only once SITE_URL says the Society's address, which the sitemap
 * and the share links use. Everywhere else, the develop deploy included, robots.txt turns them all
 * away (app/robots.ts): its address stays out of search results (decision 0017), and their visits
 * don't use up Netlify's monthly allowance.
 *
 * Both are as the site was built (buildInfo()): Netlify's CONTEXT, or Vercel's VERCEL_ENV on the
 * fallback host, and SITE_URL. A build on this machine is never production.
 */
export function welcomesSearchEngines(): boolean {
  const { deployContext, siteOrigin } = buildInfo();
  return deployContext === "production" && siteOrigin !== "";
}
