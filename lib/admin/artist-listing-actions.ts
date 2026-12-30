"use server";

import { refresh } from "next/cache";
import { getRoles, requireUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";
import {
  ADMIN_ARTISTS_PATH,
  HIDE_LISTING_MESSAGES,
  hiddenMessage,
  parseHideValue,
  type HideListingState,
} from "./artist-listings-state";

// Hides an artist's listing, or shows it again (app/admin/artists, decision 0041). Anyone can call a
// Server Function, so this checks the session and the Administrator role itself, not only the page.
// Row level security and a trigger enforce the same rule in the database, which also records who hid
// it (supabase/migrations/20261230050000_artist_listings.sql).

/** The button that was pressed says which listing, and whether to hide it. */
export async function setListingHidden(
  _previous: HideListingState,
  formData: FormData,
): Promise<HideListingState> {
  const user = await requireUser(ADMIN_ARTISTS_PATH);

  const problem = (message: string): HideListingState => ({ status: "error", message });
  const change = parseHideValue(formData.get("change"));
  // The page never sends this, so someone made the request up.
  if (!change) return problem(HIDE_LISTING_MESSAGES.unavailable);

  try {
    if (!(await getRoles(user.id)).includes("admin")) {
      return problem(HIDE_LISTING_MESSAGES.notAdmin);
    }
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("artist_listings")
      // The database puts its own time here.
      .update({ hidden_at: change.hide ? new Date().toISOString() : null })
      .eq("id", change.id)
      .select("act_name")
      .maybeSingle();
    // The list may be out of date whatever happened, so show it afresh.
    refresh();
    if (error) {
      console.error("Hiding or showing an artist listing failed:", error.code, error.message);
      return problem(HIDE_LISTING_MESSAGES.unavailable);
    }
    if (!data) return problem(HIDE_LISTING_MESSAGES.gone);
    const actName = (data as { act_name: string | null }).act_name ?? "The listing";
    return { status: "done", message: hiddenMessage(actName, change.hide) };
  } catch (cause) {
    console.error("Hiding or showing an artist listing failed:", cause);
    return problem(HIDE_LISTING_MESSAGES.unavailable);
  }
}
