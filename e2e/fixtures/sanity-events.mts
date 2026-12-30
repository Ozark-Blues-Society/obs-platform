/**
 * Synthetic events and venues for the events calendar's end-to-end tests (backlog P-2), which the
 * e2e stand-in for Sanity serves with the documents in ./sanity-content.mts. Events start at
 * 01:00 UTC some days from the day the run started (7 or 8 PM the evening before in Central Time),
 * on the run's one clock (./clock.mts), so the stand-in and the tests, which read their
 * expectations from these starts, have the same dates. The
 * members-only event's venue, description and ticket sale hold MEMBERS_ONLY_MARKER, so a test can
 * check that no response reaches a viewer who may not see it. Its photo is public, like its title.
 * One event is at a venue from the venue directory, whose entry has a booking contact.
 *
 * The jam is a member's, the blues night a venue director's, and the past show a member's whose
 * account is deleted (decision 0034); the Society posted the others (decision 0041). The senders'
 * names hold MEMBERS_ONLY_MARKER: the site says that a member posted an event, never which one.
 *
 * Every venue has a web address, so it has a page (backlog V-3). Venues are public, so the secret
 * hall's page shows its name and address to anyone, marker included; what its page must never show
 * is the members-only social, the one event there. One more venue is only a draft, so outside a
 * preview its web address has no page.
 */
import { daysFromNow, startIn } from "./clock.mts";
import { JUKE_JOINT, MEMBERS_ONLY_MARKER, photo } from "./sanity-content.mts";
import { FAILING_CAMPAIGN_ID, ZEFFY_CAMPAIGNS } from "./zeffy-campaigns.mts";

export const VENUES = {
  open: {
    id: "venue-e2e-old-mill",
    slug: "e2e-old-mill",
    name: "E2E Old Mill Music Hall",
    address: "410 Mill Street, Riverbend",
    mapUrl: "https://example.com/map/e2e-old-mill",
  },
  secret: {
    id: "venue-e2e-secret-hall",
    slug: "e2e-secret-hall",
    name: `E2E secret hall ${MEMBERS_ONLY_MARKER}`,
    address: `1 Hidden Lane ${MEMBERS_ONLY_MARKER}`,
  },
} as const;

/** A venue that's only a draft, never published, so its web address has no page. */
export const DRAFT_VENUE = {
  id: "drafts.venue-e2e-draft-hall",
  slug: "e2e-draft-hall",
  name: "E2E draft hall",
  address: "5 Draft Street, Riverbend",
} as const;

export const EVENTS = {
  /** A concert for everyone, with a members' price. */
  concert: { slug: "e2e-open-concert", title: "E2E open concert", start: startIn(6) },
  /** For members only, at a venue only members may see. */
  social: { slug: "e2e-members-social", title: "E2E members social", start: startIn(9) },
  /** Weekly since 16 days ago, for six weeks more: next in 5 days, before the concert. */
  jam: {
    slug: "e2e-weekly-jam",
    title: "E2E weekly jam",
    start: startIn(-16),
    until: startIn(45).slice(0, 10),
  },
  /** Over: three weeks ago. */
  past: { slug: "e2e-past-show", title: "E2E past show", start: startIn(-20) },
  /**
   * At the Juke Joint, a venue in the venue directory (./sanity-content.mts). Further ahead than
   * the upcoming events look (a year), so their lists stay as they are, but in the feed (two years).
   * The title leaves out the venue's name, so a page that shows the name got it from the venue.
   */
  jukeJoint: { slug: "e2e-blues-night", title: "E2E blues night", start: startIn(500) },
} as const;

/**
 * The events' photos (their alt text), from Sanity's image CDN. The jam and the past show have
 * none. The concert's description holds a photo with a caption and a video as well.
 */
export const EVENT_PHOTOS = {
  concert: "E2E band on the concert stage",
  social: "E2E members at the social",
  concertDescription: {
    photo: "E2E photo in the concert description",
    caption: "E2E concert photo caption",
    video: "E2E concert video",
  },
} as const;

/**
 * The events' ticket sales on Zeffy (backlog Z-3), each campaign from ./zeffy-campaigns.mts. Their
 * addresses are made up: tests answer them with a stand-in page, never Zeffy.
 */
export const TICKET_SALES = {
  concert: {
    url: "https://www.zeffy.com/en-US/ticketing/e2e-open-concert",
    campaignId: ZEFFY_CAMPAIGNS.concert.id,
  },
  social: {
    url: `https://www.zeffy.com/en-US/ticketing/e2e-members-social-${MEMBERS_ONLY_MARKER}`,
    campaignId: ZEFFY_CAMPAIGNS.social.id,
  },
  /** Zeffy fails on its campaign. */
  jam: {
    url: "https://www.zeffy.com/en-US/ticketing/e2e-weekly-jam",
    campaignId: FAILING_CAMPAIGN_ID,
  },
  past: {
    url: "https://www.zeffy.com/en-US/ticketing/e2e-past-show",
    campaignId: ZEFFY_CAMPAIGNS.concert.id,
  },
} as const;

const ticketSale = (sale: { url: string; campaignId: string }) => ({
  _type: "zeffyCampaign",
  ...sale,
});

function body(text: string) {
  return [
    {
      _type: "block",
      _key: "b1",
      style: "normal",
      markDefs: [],
      children: [{ _type: "span", _key: "s1", text, marks: [] }],
    },
  ];
}

function event(
  { slug, title, start }: { slug: string; title: string; start: string },
  fields: Record<string, unknown>,
) {
  return {
    _id: `event-${slug}`,
    _type: "event",
    _createdAt: daysFromNow(-30),
    _updatedAt: daysFromNow(-1),
    _rev: "e2e",
    title,
    slug: { _type: "slug", current: slug },
    start,
    recurrence: { frequency: "none" },
    visibility: { _type: "visibility", audience: "everyone" },
    ...fields,
  };
}

const venueRef = (id: string) => ({ _type: "reference", _ref: id });

/** Who sent the jam and the blues night. No fixture member has this profile ID. */
export const SENDER = {
  profileId: "0e2e0e2e-0000-4000-8000-000000000041",
  name: `E2E sender ${MEMBERS_ONLY_MARKER}`,
};

export const EVENT_DOCUMENTS = [
  ...[...Object.values(VENUES), DRAFT_VENUE].map(({ id, slug, ...fields }) => ({
    _id: id,
    _type: "venue",
    _createdAt: daysFromNow(-30),
    _updatedAt: daysFromNow(-30),
    _rev: "e2e",
    slug: { _type: "slug", current: slug },
    ...fields,
  })),
  event(EVENTS.concert, {
    category: "concert",
    priceText: "$15",
    memberPrice: "$10",
    venue: venueRef(VENUES.open.id),
    image: photo("e2eConcertPhoto1", EVENT_PHOTOS.concert),
    body: [
      ...body(`The ${EVENTS.concert.title} in full.`),
      {
        ...photo("e2eConcertInline1", EVENT_PHOTOS.concertDescription.photo),
        _key: "img",
        caption: EVENT_PHOTOS.concertDescription.caption,
      },
      {
        _type: "videoBlock",
        _key: "video",
        url: "https://youtu.be/dQw4w9WgXcQ",
        title: EVENT_PHOTOS.concertDescription.video,
      },
    ],
    zeffyCampaign: ticketSale(TICKET_SALES.concert),
  }),
  event(EVENTS.social, {
    category: "society",
    priceText: "Free",
    visibility: { _type: "visibility", audience: "members" },
    venue: venueRef(VENUES.secret.id),
    image: photo("e2eSocialPhoto1", EVENT_PHOTOS.social),
    body: body(`The ${EVENTS.social.title} in full. ${MEMBERS_ONLY_MARKER}`),
    zeffyCampaign: ticketSale(TICKET_SALES.social),
  }),
  event(EVENTS.jam, {
    category: "jam",
    priceText: "Free",
    recurrence: { frequency: "weekly", until: EVENTS.jam.until },
    venue: venueRef(VENUES.open.id),
    body: body(`The ${EVENTS.jam.title} in full.`),
    zeffyCampaign: ticketSale(TICKET_SALES.jam),
    submittedBy: SENDER,
    submissionStatus: "published",
  }),
  event(EVENTS.past, {
    category: "concert",
    priceText: "$10",
    venue: venueRef(VENUES.open.id),
    body: body(`The ${EVENTS.past.title} in full.`),
    zeffyCampaign: ticketSale(TICKET_SALES.past),
    submissionStatus: "published",
  }),
  event(EVENTS.jukeJoint, {
    category: "concert",
    priceText: "$12",
    venue: venueRef(JUKE_JOINT.id),
    body: body(`The ${EVENTS.jukeJoint.title} in full.`),
    submittedBy: { ...SENDER, directorOf: venueRef(JUKE_JOINT.id) },
    submissionStatus: "published",
  }),
];
