import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { createSessionAuth, type SessionAuth } from "./auth";
import { getSupabaseConfig, SESSION_COOKIE_OPTIONS } from "./config";

/**
 * A Supabase client for Server Components, Server Functions and Route Handlers. It acts as the
 * person making the request: the signed-in member, or an anonymous visitor. It always uses the
 * publishable key, so row level security applies to everything it reads and writes. Create one per
 * request and never share it between requests.
 */
export async function createClient() {
  const sessionCookies = await requestCookies();
  const { url, publishableKey } = getSupabaseConfig();

  return createServerClient(url, publishableKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: sessionCookies,
  });
}

/**
 * Supabase Auth for the person making the request, for the sign-in calls in lib/auth/actions.ts:
 * sign-in links, password sign-in, setting a password, signing out. It tells Auth the visitor's
 * address, so Auth's rate limits count per visitor (./auth.ts). It does nothing but Auth: use
 * createClient() for data and for checking who is signed in.
 */
export async function createAuth(): Promise<SessionAuth> {
  const sessionCookies = await requestCookies();
  return createSessionAuth(getSupabaseConfig(), sessionCookies);
}

/** The request's cookies, where both clients keep the member's session. */
async function requestCookies(): Promise<CookieMethodsServer> {
  // Wait for a real request before anything else. Checking a session reads the clock (is the token
  // still valid?), and under Cache Components a prerender, even one for prefetching that can read
  // cookies, must not. It also means the callers' config checks never run at build time.
  await connection();
  const cookieStore = await cookies();

  return {
    getAll() {
      return cookieStore.getAll();
    },
    setAll(cookiesToSet) {
      try {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      } catch {
        // Server Components can't set cookies; only Server Functions and Route Handlers can. The
        // proxy (proxy.ts) refreshes the session before any page renders, so nothing is lost.
      }
    },
  };
}
