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
