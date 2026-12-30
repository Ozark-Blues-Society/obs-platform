import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

/**
 * A Supabase client that is always a visitor, whoever makes the request, for pages that show
 * everyone the same thing. Row level security also gives signed-in people their own rows, and staff
 * everyone's, which such a page would then show them (createClient() in ./server.ts reads as the
 * person asking). Under Cache Components, wait for connection() before using it.
 */
export function createVisitorClient() {
  const { url, publishableKey } = getSupabaseConfig();
  return createClient(url, publishableKey, {
    // Nobody's session: don't store, refresh or look for one.
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
