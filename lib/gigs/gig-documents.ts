// The Sanity documents a member's gig becomes (decision 0003, backlog N-1): a draft event, and a
// draft venue when the gig is somewhere that isn't on the list yet. Drafts only: their IDs start
// with "drafts.", so nothing shows on the site until an editor publishes them in the Studio. No
// server code, so the tests can check the documents.

import type { SubmissionStatus } from "@/sanity/schemas/options";
import type { GigDetails } from "./gig-state";

/** The member who sent the gig. */
export type GigSubmitterInfo = {
  profileId: string;
  name: string;
  /**
   * The venue's Sanity ID, when they sent it as that venue's director (backlog V-4). Null for a gig
   * of their own.
   */
  directorOf: string | null;
};

/** The documents' IDs without "drafts.": what they'll be called once published. */
export type GigDocumentIds = { event: string; venue: string };

/** A Sanity image asset the photo was uploaded as, with the member's description of it. */
export type GigPhoto = { assetId: string; alt: string };

type Reference = {
  _type: "reference";
  _ref: string;
  _weak?: true;
  _strengthenOnPublish?: { type: string };
};

type Block = {
  _type: "block";
  _key: string;
  style: "normal";
  markDefs: [];
  children: { _type: "span"; _key: string; text: string; marks: [] }[];
};

export type GigEventDraft = {
  _id: string;
  _type: "event";
  /** Who sent it. `directorOf` marks an event from a venue's director, and says which venue. */
  submittedBy: { profileId: string; name: string; directorOf?: Reference };
  submissionStatus: SubmissionStatus;
  title: string;
  slug: { _type: "slug"; current: string };
  start: string;
  recurrence: { frequency: "none" };
  venue: Reference;
  category: "concert";
  priceText?: string;
  visibility: { _type: "visibility"; audience: "everyone" };
  image?: { _type: "image"; asset: Reference; alt: string };
  body: Block[];
};

export type GigVenueDraft = {
  _id: string;
  _type: "venue";
  name: string;
  /** Its page's web address (backlog V-3), from the name. An editor can change it. */
  slug: { _type: "slug"; current: string };
  address: string;
  mapUrl?: string;
};

/** Sanity keeps a draft under its published ID with this in front. */
const DRAFT_PREFIX = "drafts.";

/** The longest web address the event and venue schemas allow (slugField's maxLength). */
const SLUG_MAX_LENGTH = 96;

/** Text as a web address's words: lowercase letters and digits, joined by hyphens. */
function slugWords(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The event's web address, from its title and date, such as mavis-crane-band-2026-12-04: letters
 * and digits only, as the Studio's slug rule wants. The date keeps two gigs of the same name
 * apart. An editor can change it before publishing.
 */
export function gigSlug(title: string, date: string): string {
  const room = SLUG_MAX_LENGTH - date.length - 1;
  const start = slugWords(title).slice(0, room).replace(/-+$/, "");
  return start ? `${start}-${date}` : date;
}

/**
 * A new venue's web address, from the name the member typed, such as the-blue-room: letters and
 * digits only, as the Studio's slug rule wants. A name with neither gets "venue". If another venue
 * has it already, the Studio says so, and the editor changes it before publishing the venue.
 */
export function venueSlug(name: string): string {
  return slugWords(name).slice(0, SLUG_MAX_LENGTH).replace(/-+$/, "") || "venue";
}

/**
 * The description as Sanity's rich text: a paragraph for each block of text between blank lines,
 * with single line breaks kept inside it.
 */
export function descriptionBlocks(description: string): Block[] {
  return description
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph, index) => ({
      _type: "block",
      _key: `p${index}`,
      style: "normal",
      markDefs: [],
      children: [{ _type: "span", _key: `p${index}s`, text: paragraph, marks: [] }],
    }));
}

/**
 * The drafts for a gig that passed the checks: the event, waiting for an editor, and the venue
 * when it's new. The event points at a venue on the list as published content does. It points at a
 * new venue weakly, the way the Studio does when an editor creates a venue from an event: a draft
 * may point at a document that isn't published yet, and Sanity makes the reference a normal one
 * when the event is published, which the Studio allows only once the venue is.
 */
export function gigDrafts({
  gig,
  submitter,
  ids,
  photo,
}: {
  gig: GigDetails;
  submitter: GigSubmitterInfo;
  ids: GigDocumentIds;
  photo: GigPhoto | null;
}): { event: GigEventDraft; venue: GigVenueDraft | null } {
  const venue: GigVenueDraft | null =
    gig.venue.kind === "new"
      ? {
          _id: `${DRAFT_PREFIX}${ids.venue}`,
          _type: "venue",
          name: gig.venue.name,
          slug: { _type: "slug", current: venueSlug(gig.venue.name) },
          address: gig.venue.address,
          ...(gig.venue.mapUrl && { mapUrl: gig.venue.mapUrl }),
        }
      : null;
  const venueRef: Reference =
    gig.venue.kind === "new"
      ? {
          _type: "reference",
          _ref: ids.venue,
          _weak: true,
          _strengthenOnPublish: { type: "venue" },
        }
      : { _type: "reference", _ref: gig.venue.id };

  const event: GigEventDraft = {
    _id: `${DRAFT_PREFIX}${ids.event}`,
    _type: "event",
    submittedBy: {
      profileId: submitter.profileId,
      name: submitter.name,
      // Weak, as the schema has it: it says who sent the event, and mustn't keep an editor from
      // deleting the venue once no event is there.
      ...(submitter.directorOf !== null && {
        directorOf: { _type: "reference", _ref: submitter.directorOf, _weak: true },
      }),
    },
    submissionStatus: "pending",
    title: gig.title,
    slug: { _type: "slug", current: gigSlug(gig.title, gig.date) },
    start: gig.start,
    recurrence: { frequency: "none" },
    venue: venueRef,
    // Members post gigs: live music. An editor can pick another category before publishing.
    category: "concert",
    ...(gig.price && { priceText: gig.price }),
    visibility: { _type: "visibility", audience: "everyone" },
    ...(photo && {
      image: {
        _type: "image",
        asset: { _type: "reference", _ref: photo.assetId },
        alt: photo.alt,
      },
    }),
    body: descriptionBlocks(gig.description),
  };
  return { event, venue };
}
