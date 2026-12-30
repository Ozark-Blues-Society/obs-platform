import type { NextRequest } from "next/server";
import { primaryDomainRedirect } from "@/lib/site/primary-domain";
import { resizedCopy } from "@/lib/site/resized-copies";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16 renamed Middleware to Proxy. This one sends visitors on the Society's other domains to
// the primary one (see lib/site/primary-domain.ts), keeps image services from copying people's photos
// (see lib/site/resized-copies.ts), and keeps Supabase sessions fresh on every page and Server
// Function request (see lib/supabase/proxy.ts).
export async function proxy(request: NextRequest) {
  return primaryDomainRedirect(request) ?? resizedCopy(request) ?? updateSession(request);
}

export const config = {
  matcher: [
    // Everything except build assets and static files (they carry no session). A static file has a
    // plain address: Netlify reads "/%5Fipx/x.png" as one of the addresses below.
    "/((?!_next/static|favicon.ico|(?:[\\w-]+/)*[\\w.-]+\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
    // Resized copies, whatever the address ends in (lib/site/resized-copies.ts).
    "/_ipx/:path*",
  ],
};
