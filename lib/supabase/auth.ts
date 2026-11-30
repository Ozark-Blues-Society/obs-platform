// Supabase Auth for the site's own sign-in calls, made so that Auth counts its rate limits per
// visitor instead of per server (security review finding F5, docs/security-review.md).
//
// Hosted Supabase limits Auth requests per network address (for example 30 sign-in links per 5
// minutes), and every Auth call the site makes comes from its own server. Without this, all
// members share one allowance: a launch-day rush, or one script, would stop everyone signing in.
// Supabase's fix, in its rate limits guide ("IP address forwarding"): send the visitor's address
// in Sb-Forwarded-For, with a secret key. Publishable keys can't do it.
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env/server";
import { SESSION_COOKIE_OPTIONS, type SupabaseConfig } from "./config";

/** The header that gives Supabase Auth the visitor's address for its rate limits. */
export const FORWARDED_FOR_HEADER = "sb-forwarded-for";

/** The Supabase Auth calls the site makes for a visitor, and nothing else (see createSessionAuth). */
export type SessionAuth = Pick<
  SupabaseClient["auth"],
  "getClaims" | "signInWithOtp" | "verifyOtp" | "signInWithPassword" | "updateUser" | "signOut"
>;

// An IPv4 or IPv6 address as text, and nothing else (Supabase Auth parses it properly).
const ADDRESS = /^[0-9A-Fa-f:.]{2,45}$/;

type NetlifyGlobal = { context?: { ip?: unknown } | null };

let warnedNoSecretKey = false;

/**
 * The visitor's network address, as Netlify gives it to the function or edge function serving
 * the request (`Netlify.context.ip`), or null: locally, in CI and on any other host.
 *
 * Not a request header. proxy.ts runs as a Netlify edge function, and Netlify's edge runtime takes
 * x-nf-client-connection-ip off the request before the code sees it; Next.js 16 passes the proxy
 * no address either. On a host that doesn't set that header itself, a visitor could send one and
 * pick their own rate limits, and x-forwarded-for's first entry is whatever the visitor sent.
 */
export function visitorAddress(): string | null {
  const ip = (globalThis as { Netlify?: NetlifyGlobal }).Netlify?.context?.ip;
  return typeof ip === "string" && ADDRESS.test(ip) ? ip : null;
}

/**
 * Supabase Auth for one request, whose session lives in the cookies `cookies` reads and writes
 * (stored as the data client stores them: SESSION_COOKIE_OPTIONS).
 *
 * With SUPABASE_SECRET_KEY set, it calls Auth with the secret key, plus the visitor's address in
 * Sb-Forwarded-For when Netlify gives one. Without the key, it uses the publishable key and Auth
 * counts every visitor against the server's address, as before (fine locally).
 *
 * It returns the client's `auth` and nothing more, typed down to the calls the site makes. With no
 * session, supabase-js sends the key as the bearer token, so a table, function or file request on a
 * secret-key client would act as the service role and skip row level security. Data goes through
 * createClient() (./server.ts), which always uses the publishable key.
 */
export function createSessionAuth(
  config: SupabaseConfig,
  cookies: CookieMethodsServer,
): SessionAuth {
  const secretKey = serverEnv("SUPABASE_SECRET_KEY").SUPABASE_SECRET_KEY;
  const address = visitorAddress();
  if (address && !secretKey && !warnedNoSecretKey) {
    warnedNoSecretKey = true;
    console.warn(
      "SUPABASE_SECRET_KEY isn't set, so Supabase Auth counts every visitor's sign-ins against " +
        "the site's own address (README, Sign-in).",
    );
  }

  const client = createServerClient(config.url, secretKey ?? config.publishableKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies,
    ...(secretKey && address ? { global: { headers: { [FORWARDED_FOR_HEADER]: address } } } : {}),
  });
  return client.auth;
}
