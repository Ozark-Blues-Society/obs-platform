import { NextResponse, type NextRequest } from "next/server";
import { buildInfo } from "@/lib/env/server";

/** The hosting service's own addresses for the site: Netlify's, or Vercel's on the fallback host. */
const HOSTING_ADDRESS = /\.(?:netlify|vercel)\.app$/;

/** Where Let's Encrypt checks a domain, on that domain, before the certificate covers it. */
const CERTIFICATE_CHECK = "/.well-known/acme-challenge/";

/** A host as a name to compare: lower case, without its port or a leading "www.". */
function bareName(host: string): string {
  return host
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
}

/**
 * Sends a visitor who arrives on another of the Society's domains to the same page on the primary
 * one, SITE_URL, with a permanent redirect (301, decision 0032). Null when the request is already
 * where it belongs. The path stays the same, so the old site's addresses (./redirects.ts) work on
 * every domain.
 *
 * Netlify does this itself only between the primary domain and its own www name, so those two are
 * left to it. On any other domain alias it shows the site as it is, and its remedy is a rule in
 * netlify.toml that names each domain, which this public repository never does (decision 0017).
 * So this rule names none: whatever isn't the primary domain goes there.
 *
 * Only the production deploy redirects, and not from its netlify.app addresses, where it's checked
 * before the domains point to it (docs/launch/launch-runbook.md, step 11.3).
 */
export function primaryDomainRedirect(request: NextRequest): NextResponse | null {
  const { deployContext, siteOrigin } = buildInfo();
  if (deployContext !== "production" || !siteOrigin) return null;

  const { host, pathname, search } = request.nextUrl;
  if (pathname.startsWith(CERTIFICATE_CHECK)) return null;

  const target = new URL(siteOrigin);
  // A request names its host twice, in its address and in its Host header. If either is the primary
  // domain it stays, so a server that rewrites one of them can't make the site redirect to itself.
  const visited = [host, request.headers.get("host") ?? host].map(bareName);
  if (visited.some((name) => name === bareName(target.host) || HOSTING_ADDRESS.test(name))) {
    return null;
  }

  // Set part by part: a path such as "//elsewhere.example" would otherwise be read as an address.
  target.pathname = pathname;
  target.search = search;
  return NextResponse.redirect(target, 301);
}
