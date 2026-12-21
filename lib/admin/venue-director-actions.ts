"use server";

import { refresh } from "next/cache";
import { looksLikeEmail, normalizeEmail } from "@/lib/auth/sign-in-state";
import { getRoles, requireUser } from "@/lib/auth/user";
import { activeLevel, directsVenues, isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import { lookUpVenues } from "@/sanity/content/venues";
import { personName } from "./roles-state";
import {
  VENUE_DIRECTOR_MESSAGES,
  VENUE_ID,
  addProblem,
  addedMessage,
  parseVenueRemoval,
  removeProblem,
  removedMessage,
  type AddVenueDirectorField,
  type AddVenueDirectorState,
  type RemoveVenueDirectorState,
} from "./venue-directors-state";

// The Roles screen's venue director Server Functions (app/admin/roles, backlog V-2). Anyone can
// call a Server Function, so each checks the session and the Administrator role itself, not only
// the page. Row level security enforces the same rule in the database
// (supabase/migrations/20261221210000_venue_directors.sql).

const ROLES_PAGE = "/admin/roles";

type RemovedLink = {
  profiles: { first_name: string | null; last_name: string | null; email: string } | null;
};

async function isAdmin(userId: string): Promise<boolean> {
  return (await getRoles(userId)).includes("admin");
}

/** Links the account whose email address was typed in the form to the venue chosen in it. */
export async function addVenueDirector(
  _previous: AddVenueDirectorState,
  formData: FormData,
): Promise<AddVenueDirectorState> {
  const user = await requireUser(ROLES_PAGE);

  const email = normalizeEmail(formData.get("email"));
  const sentVenue = formData.get("venue");
  const venueId = typeof sentVenue === "string" ? sentVenue : "";
  const problem = (
    field: AddVenueDirectorField | null,
    message: string,
  ): AddVenueDirectorState => ({
    status: "error",
    field,
    message,
    email,
    venue: venueId,
  });

  if (!email) {
    return problem("email", VENUE_DIRECTOR_MESSAGES.emailMissing);
  }
  if (!looksLikeEmail(email)) {
    return problem("email", VENUE_DIRECTOR_MESSAGES.emailInvalid);
  }
  if (!venueId) {
    return problem("venue", VENUE_DIRECTOR_MESSAGES.venueMissing);
  }
  if (!VENUE_ID.test(venueId)) {
    // The picker only offers published venues, so someone made this one up.
    return problem("venue", VENUE_DIRECTOR_MESSAGES.venueGone);
  }

  try {
    if (!(await isAdmin(user.id))) {
      return problem(null, VENUE_DIRECTOR_MESSAGES.notAdmin);
    }

    const supabase = await createClient();
    const [{ data: profile, error: lookupError }, venues] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, first_name, last_name, email, level, expires_at")
        .eq("email", email)
        .maybeSingle(),
      lookUpVenues([venueId]),
    ]);
    if (lookupError) {
      console.error(
        "Finding the account for a venue director failed:",
        lookupError.code,
        lookupError.message,
      );
      return problem(null, VENUE_DIRECTOR_MESSAGES.unavailable);
    }
    if (!profile) {
      return problem("email", VENUE_DIRECTOR_MESSAGES.noAccount);
    }
    // An editor may have unpublished the venue since the page was shown.
    const venue = venues.get(venueId);
    if (venue?.status !== "published") {
      refresh();
      return problem("venue", VENUE_DIRECTOR_MESSAGES.venueGone);
    }

    const name = personName(profile);
    const { error } = await supabase
      .from("venue_directors")
      .insert({ profile_id: profile.id, venue_id: venueId });
    // The list of venue directors may be out of date whatever happened, so show it afresh.
    refresh();
    if (error) {
      const message = addProblem(error, name, venue.name);
      if (message === VENUE_DIRECTOR_MESSAGES.unavailable) {
        console.error("Adding a venue director failed:", error.code, error.message);
      }
      return problem(null, message);
    }
    const level = activeLevel(
      {
        kind: "member",
        userId: profile.id,
        level: isMembershipLevel(profile.level) ? profile.level : null,
        expiresAt: typeof profile.expires_at === "string" ? profile.expires_at : null,
      },
      new Date(),
    );
    return { status: "added", message: addedMessage(name, venue.name, directsVenues(level)) };
  } catch (cause) {
    console.error("Adding a venue director failed:", cause);
    return problem(null, VENUE_DIRECTOR_MESSAGES.unavailable);
  }
}

/** Removes one member's link to one venue: the Remove button that was pressed says which. */
export async function removeVenueDirector(
  _previous: RemoveVenueDirectorState,
  formData: FormData,
): Promise<RemoveVenueDirectorState> {
  const user = await requireUser(ROLES_PAGE);

  const removal = parseVenueRemoval(formData.get("remove"));
  if (!removal) {
    // The page never sends this, so someone made the request up.
    return { status: "error", message: VENUE_DIRECTOR_MESSAGES.unavailable };
  }

  try {
    if (!(await isAdmin(user.id))) {
      return { status: "error", message: VENUE_DIRECTOR_MESSAGES.notAdmin };
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("venue_directors")
      .delete()
      .eq("profile_id", removal.profileId)
      .eq("venue_id", removal.venueId)
      .select("profiles!venue_directors_profile_id_fkey(first_name, last_name, email)");
    refresh();
    if (error) {
      const message = removeProblem(error);
      if (message === VENUE_DIRECTOR_MESSAGES.unavailable) {
        console.error("Removing a venue director failed:", error.code, error.message);
      }
      return { status: "error", message };
    }
    // Each link belongs to one profile, so PostgREST embeds an object. Without generated database
    // types, supabase-js can't know that and types it as a list.
    const removed = (data as unknown as RemovedLink[] | null)?.[0]?.profiles;
    if (!removed) {
      return { status: "error", message: VENUE_DIRECTOR_MESSAGES.alreadyRemoved };
    }
    return {
      status: "removed",
      message: removedMessage(personName(removed), await venueName(removal.venueId)),
    };
  } catch (cause) {
    console.error("Removing a venue director failed:", cause);
    return { status: "error", message: VENUE_DIRECTOR_MESSAGES.unavailable };
  }
}

/** The venue's name, published or from the draft an editor left. Null if Sanity can't say. */
async function venueName(venueId: string): Promise<string | null> {
  try {
    return (await lookUpVenues([venueId])).get(venueId)?.name ?? null;
  } catch (cause) {
    // The link is gone either way; the message names "that venue" instead.
    console.error("Naming a removed director's venue failed:", cause);
    return null;
  }
}
