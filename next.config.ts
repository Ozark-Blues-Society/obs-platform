import type { NextConfig } from "next";
import { checkEnv } from "./lib/env/schema.ts";

// `next build`, `next dev` and `next start` load this file first, after Next.js has read the .env
// files: an environment variable that is set but invalid stops them here, with a message naming it
// (lib/env, backlog F-4).
checkEnv(process.env);

const nextConfig: NextConfig = {
  // Both stay on, on Netlify too (docs/decisions/0008-cache-components.md).
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      // A gig's photo travels with its form, up to 4 MB (lib/gigs/gig-state.ts MAX_PHOTO_BYTES),
      // so Server Functions take requests a little bigger than that rather than the 1 MB default.
      // Netlify refuses larger ones anyway: about 4.5 MB of image (6 MB less the Base64 it adds).
      bodySizeLimit: "4.5mb",
    },
  },
  // React writes each page's preloads (the web fonts, the Sanity preconnect) into the page's
  // <head> instead of a Link header. When `next start` rebuilt pages in the background, some came
  // out without the header, and with Inter "optional" (app/layout.tsx) such a page kept its
  // fallback font even on a fast connection (op-3ad.15, docs/performance.md). The <head> is stored
  // with the page, and pages Netlify rebuilds keep it too (op-3ad.17).
  reactMaxHeadersLength: 0,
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
