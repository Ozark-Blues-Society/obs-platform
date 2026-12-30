// Member gig submissions in Sanity (decision 0003, backlogs N-1 and N-3): the venues a member can
// pick, saving a gig as drafts for an editor to review, and the member's own gigs with where each
// stands. It writes with SANITY_API_WRITE_TOKEN, a server-only secret: this module never runs in
// the browser (server-only), and the token is never handed to anything that does. Members never
// publish: everything written here is a draft.
//
// A venue is public (sanity/schemas/documents/venue.ts), but the list of them is the members' venue
// directory (decision 0041): offer it only to active members. Reads ask for published documents
// only, twice over (the perspective, and IDs without a dot), so a venue another
// member sent, still a draft, is never offered. They skip the CDN, so a venue an editor just
// removed isn't offered or accepted. The one exception is the member's own gigs, drafts included,
// for the member alone.
//
// The daily job uses the token too, to take a deleted member's name off the gigs they sent
// (decision 0034, sanity/content/gig-senders.ts).
import "server-only";
import { createClient, type SanityClient } from "next-sanity";
import type { GigEventDraft, GigVenueDraft } from "@/lib/gigs/gig-documents";
import type { GigSenderStore } from "@/lib/jobs/former-members";
import { photoExtension, type PhotoType, type VenueChoice } from "@/lib/gigs/gig-state";
import { myGigs, type MyGig } from "@/lib/gigs/my-gigs-state";
import { serverEnv } from "@/lib/env/server";
import { apiVersion, dataset, isConfigured, projectId } from "../env";
import { createGigSenderStore } from "./gig-senders";

const env = serverEnv("SANITY_API_WRITE_TOKEN", "SANITY_API_HOST_STAND_IN");

const writeToken = env.SANITY_API_WRITE_TOKEN;

// End-to-end tests only: the local stand-in for Sanity's API (see sanity/live.ts). lib/env accepts
// only a loopback address, so a mistake can't send the token anywhere else.
const standInHost = env.SANITY_API_HOST_STAND_IN;

/**
 * Whether members can submit gigs: the Society's Sanity project exists and the website has a
 * token to write drafts with. Until then the form and its link on My Account stay off.
 */
export const gigSubmissionsOpen = isConfigured && writeToken !== undefined;

/**
 * For the daily job: takes a deleted member's name off the gigs they sent, with the write token.
 * Undefined until gig submissions are on: without the token the website can't change them, and the
 * names wait.
 */
export function gigSenderStore(): GigSenderStore | undefined {
  if (!isConfigured || !writeToken) return undefined;
  return createGigSenderStore({ projectId, dataset, token: writeToken, apiHost: standInHost });
}

let writer: SanityClient | undefined;

function writeClient(): SanityClient {
  if (!writeToken) throw new Error("SANITY_API_WRITE_TOKEN isn't set: gig submissions are off.");
  writer ??= createClient({
    projectId,
    dataset,
    apiVersion,
    useCdn: false,
    perspective: "published",
    token: writeToken,
    ...(standInHost ? { apiHost: standInHost, useProjectHostname: false } : {}),
  });
  return writer;
}

/**
 * Every published venue with a name, by name. `path("*")` matches IDs without a dot: published
 * documents, not drafts. No server code, so tests run it with groq-js.
 */
export const VENUE_CHOICES_QUERY = `*[_type == "venue" && _id in path("*") && defined(name)] | order(lower(name) asc) { _id, name }`;

/** The published venue $id, if there is one. */
export const VENUE_BY_ID_QUERY = `*[_type == "venue" && _id == $id && _id in path("*") && defined(name)][0]{ _id, name }`;

function venueChoice(value: unknown): VenueChoice | null {
  const row = (value ?? {}) as { _id?: unknown; name?: unknown };
  const name = typeof row.name === "string" ? row.name.trim() : "";
  return typeof row._id === "string" && name ? { id: row._id, name } : null;
}

/** The venues a member can pick for a gig. Throws if Sanity can't be reached. */
export async function listVenueChoices(): Promise<VenueChoice[]> {
  const rows = await writeClient().fetch<unknown>(VENUE_CHOICES_QUERY);
  return (Array.isArray(rows) ? rows : []).flatMap((row: unknown) => {
    const choice = venueChoice(row);
    return choice ? [choice] : [];
  });
}

/** The published venue with this ID, or null. Throws if Sanity can't be reached. */
export async function findVenue(id: string): Promise<VenueChoice | null> {
  return venueChoice(await writeClient().fetch<unknown>(VENUE_BY_ID_QUERY, { id }));
}

/**
 * Every event the member $profileId sent: drafts (`drafts.` and an ID without a dot) and published
 * copies (IDs without a dot) alike, with what My Account shows of each. Not a release's versions.
 * Run in the "raw" perspective, which has drafts and published documents side by side.
 */
export const MEMBER_GIGS_QUERY = `*[_type == "event" && submittedBy.profileId == $profileId && (_id in path("*") || _id in path("drafts.*"))]{ _id, title, start, submissionStatus, "slug": slug.current, "directorOf": submittedBy.directorOf._ref }`;

/**
 * The gigs the member `profileId` sent, and where each stands (lib/gigs/my-gigs-state.ts). The ID
 * is the signed-in member's, from their session: the drafts are theirs alone. Throws if Sanity
 * can't be reached.
 */
export async function listMemberGigs(profileId: string): Promise<MyGig[]> {
  const rows = await writeClient().fetch<unknown>(
    MEMBER_GIGS_QUERY,
    { profileId },
    { perspective: "raw" },
  );
  return myGigs(rows);
}

/**
 * Uploads a gig's photo to Sanity, under a plain file name rather than the one on the member's
 * device, and returns the image asset's ID. Throws if Sanity refuses it.
 */
export async function uploadGigPhoto(bytes: Uint8Array, type: PhotoType): Promise<string> {
  const asset = await writeClient().assets.upload("image", Buffer.from(bytes), {
    filename: `gig-photo.${photoExtension(type)}`,
    contentType: type,
  });
  return asset._id;
}

/**
 * Saves a gig's drafts in one transaction, so a new venue is never left without its event. Each is
 * created, never replaced: an ID that exists already makes the whole transaction fail.
 */
export async function saveGigDrafts({
  event,
  venue,
}: {
  event: GigEventDraft;
  venue: GigVenueDraft | null;
}): Promise<void> {
  if (!event._id.startsWith("drafts.") || (venue && !venue._id.startsWith("drafts."))) {
    throw new Error("A member's gig is saved as drafts only.");
  }
  const transaction = writeClient().transaction();
  if (venue) transaction.create(venue);
  transaction.create(event);
  await transaction.commit();
}
