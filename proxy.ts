import type { NextRequest } from "next/server";
import { primaryDomainRedirect } from "@/lib/site/primary-domain";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16 renamed Middleware to Proxy. This one sends visitors on the Society's other domains to
// the primary one (see lib/site/primary-domain.ts), and keeps Supabase sessions fresh on every page
// and Server Function request (see lib/supabase/proxy.ts).
export async function proxy(request: NextRequest) {
  return primaryDomainRedirect(request) ?? updateSession(request);
}

export const config = {
  matcher: [
    // Everything except build assets, image optimization and static files (they carry no session).
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
