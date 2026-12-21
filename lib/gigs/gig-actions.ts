"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { requireUser } from "@/lib/auth/user";
import { ACCOUNT_PATH, NEW_GIG_PATH, newVenueEventPath } from "@/lib/site/navigation";
import type { MyVenue } from "@/lib/venues/directors";
import {
  findVenue,
  gigSubmissionsOpen,
  listMemberGigs,
  saveGigDrafts,
  uploadGigPhoto,
} from "@/sanity/content/gig-submissions";
import { emailEditorsAboutGig } from "./editor-notice";
import { gigDrafts } from "./gig-documents";
import { forgetGigSubmission, recordGigSubmission } from "./gig-limits";
import {
  GIG_MESSAGES,
  PENDING_GIGS_MAX,
  PENDING_VENUE_EVENTS_MAX,
  VENUE_EVENT_MESSAGES,
  VENUE_ID,
  checkGig,
  sniffPhotoType,
  type GigDraft,
  type GigField,
  type SubmitGigResult,
} from "./gig-state";
import { waitingCount } from "./my-gigs-state";
import { getGigSubmitter, gigAccess, venueEventAccess } from "./submitter";

// The gig form's Server Functions: submitGig for "Submit a gig" (decision 0003, backlog N-1), and
// submitVenueEvent for "Add an event", the same form for a venue's director (decision 0030, backlog
// V-4). Anyone can call a Server Function, so each checks the session and the membership itself, and
// a director's link to the venue, then every field and the photo's bytes. The gig becomes Sanity
// drafts, written on the server with the write token (sanity/content/gig-submissions.ts), for an
// editor to review and publish. Members and directors never publish. Once the member has their
// answer, the editors get an email (./editor-notice.ts).

/** The form's text fields: everything it sends but the photo. */
const TEXT_FIELDS = [
  "title",
  "date",
  "time",
  "venue",
  "venueName",
  "venueAddress",
  "venueMapUrl",
  "price",
  "description",
  "photoAlt",
] as const satisfies readonly Exclude<GigField, "photo">[];

/** What each access check's refusal says: gigAccess()'s, and venueEventAccess()'s. */
const GIG_REFUSALS = {
  "sign-in": GIG_MESSAGES.join,
  join: GIG_MESSAGES.join,
  renew: GIG_MESSAGES.renew,
  level: GIG_MESSAGES.level,
};
const VENUE_EVENT_REFUSALS = {
  "sign-in": VENUE_EVENT_MESSAGES.level,
  join: VENUE_EVENT_MESSAGES.level,
  renew: VENUE_EVENT_MESSAGES.renew,
  level: VENUE_EVENT_MESSAGES.level,
  "not-director": VENUE_EVENT_MESSAGES.notDirector,
};

function failure(field: GigField | null, message: string): SubmitGigResult {
  return { status: "error", field, message };
}

/** The photo the form sent, or null when it sent none (an empty file input sends an empty file). */
function photoIn(form: FormData): File | null {
  const value = form.get("photo");
  return value instanceof File && (value.size > 0 || value.name !== "") ? value : null;
}

/** Saves the member's gig as a draft event (and a draft venue, when it's new) for an editor. */
export async function submitGig(form: FormData): Promise<SubmitGigResult> {
  const user = await requireUser(NEW_GIG_PATH);
  return send(form, user.id, "member");
}

/** Saves an event at a venue the member directs, the form's `venue`, as a draft for an editor. */
export async function submitVenueEvent(form: FormData): Promise<SubmitGigResult> {
  const venue = form.get("venue");
  const user = await requireUser(
    typeof venue === "string" && VENUE_ID.test(venue) ? newVenueEventPath(venue) : ACCOUNT_PATH,
  );
  return send(form, user.id, "director");
}

/** Checks and saves what the member `userId` sent, as a gig of their own or as a venue's director. */
async function send(
  form: FormData,
  userId: string,
  sender: "member" | "director",
): Promise<SubmitGigResult> {
  const messages = sender === "director" ? VENUE_EVENT_MESSAGES : GIG_MESSAGES;
  if (!gigSubmissionsOpen) return failure(null, messages.closed);
  // The pace's record of this gig (N-3), once there is one: taken back if the gig isn't saved.
  let recorded: number | null = null;
  try {
    const submitter = await getGigSubmitter(userId);
    // The venue whose director sends it: one the member directs right now, never the form's word.
    let directed: MyVenue | null = null;
    if (sender === "director") {
      const access = await venueEventAccess(submitter, form.get("venue"), new Date());
      if (!access.allowed) return failure(null, VENUE_EVENT_REFUSALS[access.reason]);
      directed = access.venue;
    } else {
      const access = gigAccess(submitter, new Date());
      if (!access.allowed) return failure(null, GIG_REFUSALS[access.reason]);
    }
    if (!submitter.name) return failure(null, messages.nameMissing);

    const draft: GigDraft = Object.fromEntries(TEXT_FIELDS.map((name) => [name, form.get(name)]));
    const photo = photoIn(form);
    const checked = checkGig(draft, photo && { size: photo.size, type: photo.type }, new Date());
    if ("field" in checked) return failure(checked.field, checked.message);
    const { gig } = checked;

    // The browser names the type from the file's name: the bytes decide.
    const bytes = photo ? new Uint8Array(await photo.arrayBuffer()) : null;
    const photoType = bytes ? sniffPhotoType(bytes) : null;
    if (bytes && !photoType) return failure("photo", GIG_MESSAGES.photoType);

    const venueName =
      directed?.name ??
      (gig.venue.kind === "new" ? gig.venue.name : (await findVenue(gig.venue.id))?.name);
    if (!venueName) return failure("venue", GIG_MESSAGES.venueUnknown);

    // The limits (decision 0003, backlog N-3), last, so a gig they refuse uploads nothing: so many
    // waiting for an editor, counted in Sanity, then the pace, which records the gig. Two gigs sent
    // at once (within SECONDS_BETWEEN_GIGS) can't both pass the count: the second is too soon after
    // the first. A director's events at their venue have limits of their own (backlog V-4).
    const directorOf = directed?.id ?? null;
    const waiting = waitingCount(await listMemberGigs(userId), directorOf);
    if (waiting >= (directed ? PENDING_VENUE_EVENTS_MAX : PENDING_GIGS_MAX)) {
      return failure(null, messages.pendingFull);
    }
    const pace = await recordGigSubmission(userId, directorOf);
    if ("refused" in pace) {
      return failure(null, pace.refused === "too-soon" ? messages.tooSoon : messages.dayFull);
    }
    recorded = pace.recorded;

    const assetId = bytes && photoType ? await uploadGigPhoto(bytes, photoType) : null;
    const ids = { event: randomUUID(), venue: randomUUID() };
    const memberName = submitter.name;
    await saveGigDrafts(
      gigDrafts({
        gig,
        submitter: { profileId: userId, name: memberName, directorOf },
        ids,
        photo: assetId && gig.photoAlt ? { assetId, alt: gig.photoAlt } : null,
      }),
    );
    // A director can send a month of shows in one sitting, and email is limited (Resend's free plan
    // sends 100 a day, sign-in emails included). So their events email the editors once: when none
    // of the others they sent for that venue is still waiting.
    if (!directed || waiting === 0) {
      after(() =>
        emailEditorsAboutGig({
          eventId: ids.event,
          title: gig.title,
          start: gig.start,
          venueName,
          newVenue: gig.venue.kind === "new",
          memberName,
          fromDirector: directed !== null,
        }),
      );
    }
    return { status: "submitted", title: gig.title };
  } catch (cause) {
    console.error("Saving a member's gig in Sanity failed:", cause);
    // Not saved, so it doesn't count against the member's pace: they're asked to try again.
    if (recorded !== null) await forgetGigSubmission(recorded);
    return failure(null, GIG_MESSAGES.unavailable);
  }
}
