// Form state for linking venue directors on the Roles screen (backlog V-2, decision 0030), and the
// wording administrators see for each outcome. Kept free of server code so the forms and the unit
// tests can import it.

import type { DatabaseErrorLike } from "./roles-state";

/** A venue a director is linked to, as the Roles screen lists it. */
export type DirectedVenue = {
  /** The venue's Sanity ID. */
  id: string;
  /** Its name, from the published venue or, once it's unpublished, from the draft left behind. */
  name: string | null;
  /** False once an editor has unpublished or deleted it: then the link does nothing. */
  published: boolean;
};

/** A member linked to at least one venue, with their venues by name. */
export type VenueDirector = {
  id: string;
  name: string;
  email: string;
  /** Whether their membership lets them act as a director now: active Business or Sponsor. */
  canDirect: boolean;
  venues: DirectedVenue[];
};

export type AddVenueDirectorField = "email" | "venue";

export type AddVenueDirectorState =
  | { status: "idle" }
  | { status: "added"; message: string }
  // `field` is null for a problem that isn't about one field. `email` and `venue` keep what was
  // sent.
  | {
      status: "error";
      field: AddVenueDirectorField | null;
      message: string;
      email: string;
      venue: string;
    };

export type RemoveVenueDirectorState =
  | { status: "idle" }
  | { status: "removed"; message: string }
  | { status: "error"; message: string };

export const VENUE_DIRECTOR_MESSAGES = {
  intro:
    "A venue director adds events at their venue from My Account, and an editor reviews each one " +
    "before it goes live. Directors need an active Business or Sponsor membership.",
  emailHint: "The address the member uses to sign in to the website.",
  emailMissing: "Enter the email address of their account.",
  emailInvalid: "Enter an email address like name@example.com.",
  venueHint: "The published venues, from the Content Studio.",
  venueMissing: "Choose a venue.",
  noVenues: "No venues are published yet. Editors add them in the Content Studio.",
  venueGone: "That venue isn't published any more. Choose another.",
  noAccount:
    "No account uses that email address. Check the spelling. A venue director needs an account on " +
    "the website, the kind members have.",
  notAdmin: "Only administrators can add and remove venue directors.",
  alreadyRemoved: "That venue director was already removed.",
  none: "No one directs a venue yet.",
  cantDirect:
    "Can't add events at the moment: their membership isn't an active Business or Sponsor membership.",
  unpublished: "Not published any more, so this link does nothing.",
  deletedVenue: "A deleted venue",
  unavailable: "Venue directors can't be changed right now. Please try again in a few minutes.",
  listUnavailable:
    "The venue directors can't be shown right now. Please try again in a few minutes.",
} as const;

export function addedMessage(name: string, venue: string, canDirect: boolean): string {
  const added = `${name} now directs ${venue}.`;
  return canDirect
    ? added
    : `${added} They can add events there once they have an active Business or Sponsor membership.`;
}

/** `venue` is null when the venue can't be named: deleted, or Sanity didn't answer. */
export function removedMessage(name: string, venue: string | null): string {
  return `${name} no longer directs ${venue ?? "that venue"}.`;
}

/** What to tell an administrator when the database refuses to link `name` to `venue`. */
export function addProblem(error: DatabaseErrorLike, name: string, venue: string): string {
  switch (error.code) {
    case "23505": // unique_violation
      return `${name} already directs ${venue}.`;
    case "23503": // foreign_key_violation: the account was deleted in the meantime
      return VENUE_DIRECTOR_MESSAGES.noAccount;
    case "42501": // insufficient_privilege: row level security
      return VENUE_DIRECTOR_MESSAGES.notAdmin;
    default:
      return VENUE_DIRECTOR_MESSAGES.unavailable;
  }
}

/** What to tell an administrator when the database refuses to remove a link. */
export function removeProblem(error: DatabaseErrorLike): string {
  return error.code === "42501"
    ? VENUE_DIRECTOR_MESSAGES.notAdmin
    : VENUE_DIRECTOR_MESSAGES.unavailable;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A published Sanity document ID, as public.venue_directors accepts it: drafts and versions in a
 * release have a dot in theirs (supabase/migrations/20261221210000_venue_directors.sql).
 */
export const VENUE_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/;

/** The value of the Remove button for one director's venue: what removeVenueDirector() receives. */
export function venueRemovalValue(profileId: string, venueId: string): string {
  return `${profileId}:${venueId}`;
}

/** Reads a Remove button's value back. Null for anything venueRemovalValue() doesn't produce. */
export function parseVenueRemoval(
  value: FormDataEntryValue | null,
): { profileId: string; venueId: string } | null {
  if (typeof value !== "string") {
    return null;
  }
  const [profileId, venueId, ...rest] = value.split(":");
  return rest.length === 0 && UUID.test(profileId) && VENUE_ID.test(venueId ?? "")
    ? { profileId, venueId }
    : null;
}

/** The Remove button's accessible name, which says whose link to which venue it removes. */
export function removeLabel(director: string, venue: string | null): string {
  return `Remove ${director} as director of ${venue ?? "the deleted venue"}`;
}
