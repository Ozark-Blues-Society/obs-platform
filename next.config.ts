import type { NextConfig } from "next";
import { checkEnv } from "./lib/env/schema.ts";
import { oldAddressRedirects } from "./lib/site/redirects.ts";

// `next build`, `next dev` and `next start` load this file first, after Next.js has read the .env
// files: an environment variable that is set but invalid stops them here, with a message naming it
// (lib/env, backlog F-4).
checkEnv(process.env);

const siteUrl = process.env.SITE_URL?.trim();
const blogIsShown = process.env.SHOW_BLOG?.trim() === "true";

const nextConfig: NextConfig = {
  // Written into the build (lib/env/server.ts buildInfo()): which kind of deploy it is for,
  // Netlify's CONTEXT ("production" for the main branch) or Vercel's VERCEL_ENV, and the site's
  // address (SITE_URL) for search engines and link previews. Netlify sets CONTEXT while it builds,
  // but not for the functions that render pages later. And the address must be the same in a
  // prerendered page and in what renders at request time, or a page carries two share images.
  // ALLOW_SEARCH_ENGINES is written in too, so robots.txt, made once by the build, and the sitemap,
  // made at request time, always agree. So is SHOW_BLOG, the blog's switch (lib/env/blog.ts).
  env: {
    DEPLOY_CONTEXT: process.env.CONTEXT || process.env.VERCEL_ENV || "",
    SITE_ORIGIN: siteUrl ? new URL(siteUrl).origin : "",
    SEARCH_ENGINES_ALLOWED: process.env.ALLOW_SEARCH_ENGINES?.trim() === "true" ? "true" : "",
    BLOG_SHOWN: blogIsShown ? "true" : "",
  },
  // Both stay on, on Netlify too (docs/decisions/0008-cache-components.md).
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Every build compiles from scratch. With Turbopack's build cache on (the default), a build
    // that started from an older .next/cache sometimes shipped the old CSS: app/globals.css had
    // changed and the build passed, but the styles were the old ones, and building the same code
    // again kept them (op-73f.45). Netlify keeps .next/cache from one deploy to the next. Turn this
    // on again only once a newer Next.js is shown to have fixed it.
    turbopackFileSystemCacheForBuild: false,
    serverActions: {
      // A gig's photo travels with its form, up to 4 MB (lib/gigs/gig-state.ts MAX_PHOTO_BYTES),
      // so Server Functions take requests a little bigger than that rather than the 1 MB default.
      // Netlify refuses larger ones anyway: about 4.5 MB of image (6 MB less the Base64 it adds).
      bodySizeLimit: "4.5mb",
    },
  },
  // React writes each page's preloads (the web fonts, the Sanity preconnect) into the page's
  // <head> instead of a Link header. When `next start` rebuilt pages in the background, some came
  // out without the header, and with Figtree "optional" (app/layout.tsx) such a page kept its
  // fallback font even on a fast connection (op-3ad.15, docs/performance.md). The <head> is stored
  // with the page, and pages Netlify rebuilds keep it too (op-3ad.17).
  reactMaxHeadersLength: 0,
  // The old website's addresses, sent on to their new pages (lib/site/redirects.ts, backlog P-7).
  // They run before any page, so before the Studio pages' `/<web address>` route too.
  async redirects() {
    return oldAddressRedirects(blogIsShown);
  },
  // While the blog is hidden (decision 0041), its addresses, and the digest made from its posts, get
  // the site's 404 page: they're answered as an address that no route has. The pages refuse on their
  // own as well, but a post's page then has no text in it until its scripts run.
  async rewrites() {
    const hidden = blogIsShown ? [] : ["/blog/:path*", "/admin/digest"];
    return { beforeFiles: hidden.map((source) => ({ source, destination: "/404/hidden" })) };
  },
  // Security headers (docs/security-review.md). They're set here because Netlify adds none of
  // them itself, and its own header rules (netlify.toml) skip server-rendered pages.
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // HTTPS only from the first visit on, for a year (browsers ignore it over plain HTTP, so
          // local development is unaffected). Not includeSubDomains: other hosts on the Society's
          // domain aren't this site's to decide.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // No other site may show these pages in a frame, where a click meant for its own page could
        // land on a button of ours (sign-in, My Account, admin). The Content Studio is left as
        // Sanity ships it; its Presentation tool frames pages from this same site.
        source: "/((?!studio(?:/|$)).*)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
