import { requireEnv } from "@/lib/env/schema";
import { buildInfo, serverEnv } from "@/lib/env/server";

/**
 * The site's own address, from SITE_URL, such as https://example.org: links in an email must be
 * absolute. Throws an EnvError when SITE_URL isn't set or isn't a web address.
 */
export function siteUrl(): string {
  const value = requireEnv(
    serverEnv("SITE_URL"),
    "SITE_URL",
    "links in emails need the site's address, such as https://<Society domain>.",
  );
  return new URL(value).origin;
}

/** Where `next dev` and `next start` run on this machine. */
const LOCAL_ORIGIN = "http://localhost:3000";

/**
 * The site's address in what search engines and link previews read (the sitemap, robots.txt and
 * the share images' addresses): SITE_URL as the site was built (buildInfo()), so a prerendered
 * page and a request-time render agree, or this machine's when it wasn't set. Unlike siteUrl(), it
 * doesn't throw: a deploy built without SITE_URL, such as the develop deploy, keeps search engines
 * out (lib/site/search-engines.ts), and its link previews just show no picture.
 */
export function publicOrigin(): string {
  return buildInfo().siteOrigin || LOCAL_ORIGIN;
}
