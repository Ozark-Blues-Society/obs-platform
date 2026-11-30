"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { requireUser } from "@/lib/auth/user";
import type { LockReason } from "@/lib/members/access";
import { NEW_GIG_PATH } from "@/lib/site/navigation";
import {
  findVenue,
  gigSubmissionsOpen,
  listMemberGigs,
  saveGigDrafts,
  uploadGigPhoto,
} from "@/sanity/content/gig-submissions";
import { emailEditorsAboutGig } from "./editor-notice";
import { gigDrafts } from "./gig-documents";
import { forgetGigSubmission, recordGigSubmission, type GigPaceRefusal } from "./gig-limits";
import {
  GIG_MESSAGES,
  PENDING_GIGS_MAX,
  checkGig,
  sniffPhotoType,
  type GigDraft,
  type GigField,
  type SubmitGigResult,
} from "./gig-state";
import { waitingCount } from "./my-gigs-state";
import { getGigSubmitter, gigAccess } from "./submitter";

// The "Submit a gig" form's Server Function (decision 0003, backlog N-1). Anyone can call a Server
// Function, so it checks the session and the membership itself, then every field and the photo's
// bytes. The gig becomes Sanity drafts, written on the server with the write token
// (sanity/content/gig-submissions.ts), for an editor to review and publish. Members never
// publish. Once the member has their answer, the editors get an email (./editor-notice.ts).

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

const REFUSALS: Record<LockReason, string> = {
  "sign-in": GIG_MESSAGES.join,
  join: GIG_MESSAGES.join,
  renew: GIG_MESSAGES.renew,
  level: GIG_MESSAGES.level,
};

const PACE_REFUSALS: Record<GigPaceRefusal, string> = {
  "too-soon": GIG_MESSAGES.tooSoon,
  "day-full": GIG_MESSAGES.dayFull,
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
  if (!gigSubmissionsOpen) return failure(null, GIG_MESSAGES.closed);
  // The pace's record of this gig (N-3), once there is one: taken back if the gig isn't saved.
  let recorded: number | null = null;
  try {
    const submitter = await getGigSubmitter(user.id);
    const access = gigAccess(submitter, new Date());
    if (!access.allowed) return failure(null, REFUSALS[access.reason]);
    if (!submitter.name) return failure(null, GIG_MESSAGES.nameMissing);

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
      gig.venue.kind === "new" ? gig.venue.name : (await findVenue(gig.venue.id))?.name;
    if (!venueName) return failure("venue", GIG_MESSAGES.venueUnknown);

    // The member's limits (decision 0003, backlog N-3), last, so a gig they refuse uploads
    // nothing: at most PENDING_GIGS_MAX gigs waiting for an editor, counted in Sanity, then the
    // pace, which records the gig. Two gigs sent at once (within SECONDS_BETWEEN_GIGS) can't both
    // pass the count: the second is too soon after the first.
    if (waitingCount(await listMemberGigs(submitter.userId)) >= PENDING_GIGS_MAX) {
      return failure(null, GIG_MESSAGES.pendingFull);
    }
    const pace = await recordGigSubmission(submitter.userId);
    if ("refused" in pace) return failure(null, PACE_REFUSALS[pace.refused]);
    recorded = pace.recorded;

    const assetId = bytes && photoType ? await uploadGigPhoto(bytes, photoType) : null;
    const ids = { event: randomUUID(), venue: randomUUID() };
    const memberName = submitter.name;
    await saveGigDrafts(
      gigDrafts({
        gig,
        submitter: { profileId: submitter.userId, name: memberName },
        ids,
        photo: assetId && gig.photoAlt ? { assetId, alt: gig.photoAlt } : null,
      }),
    );
    after(() =>
      emailEditorsAboutGig({
        eventId: ids.event,
        title: gig.title,
        start: gig.start,
        venueName,
        newVenue: gig.venue.kind === "new",
        memberName,
      }),
    );
    return { status: "submitted", title: gig.title };
  } catch (cause) {
    console.error("Saving a member's gig in Sanity failed:", cause);
    // Not saved, so it doesn't count against the member's pace: they're asked to try again.
    if (recorded !== null) await forgetGigSubmission(recorded);
    return failure(null, GIG_MESSAGES.unavailable);
  }
}
