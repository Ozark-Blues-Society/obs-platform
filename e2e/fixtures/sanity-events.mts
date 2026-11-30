/**
 * Synthetic events and venues for the events calendar's end-to-end tests (backlog P-2), which the
 * e2e stand-in for Sanity serves with the documents in ./sanity-content.mts. Events start at
 * 01:00 UTC some days from today (7 or 8 PM the evening before in Central Time): the same all day,
 * in the stand-in and in the tests, which read their expectations from these starts. The
 * members-only event's venue, description and ticket sale hold MEMBERS_ONLY_MARKER, so a test can
 * check that no response reaches a viewer who may not see it. Its photo is public, like its title.
 * One event is at a venue from the venue directory, whose entry has a booking contact.
 */
import { JUKE_JOINT, MEMBERS_ONLY_MARKER, photo } from "./sanity-content.mts";
import { FAILING_CAMPAIGN_ID, ZEFFY_CAMPAIGNS } from "./zeffy-campaigns.mts";

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();

/** 01:00 UTC, `days` days from today in UTC. */
function startIn(days: number): string {
  const today = new Date();
  return new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, 1),
  ).toISOString();
}

export const VENUES = {
  open: {
    id: "venue-e2e-old-mill",
    name: "E2E Old Mill Music Hall",
    address: "410 Mill Street, Riverbend",
    mapUrl: "https://example.com/map/e2e-old-mill",
  },
  secret: {
    id: "venue-e2e-secret-hall",
    name: `E2E secret hall ${MEMBERS_ONLY_MARKER}`,
    address: `1 Hidden Lane ${MEMBERS_ONLY_MARKER}`,
  },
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

export const EVENT_DOCUMENTS = [
  ...Object.values(VENUES).map(({ id, ...fields }) => ({
    _id: id,
    _type: "venue",
    _createdAt: daysFromNow(-30),
    _updatedAt: daysFromNow(-30),
    _rev: "e2e",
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
  }),
  event(EVENTS.past, {
    category: "concert",
    priceText: "$10",
    venue: venueRef(VENUES.open.id),
    body: body(`The ${EVENTS.past.title} in full.`),
    zeffyCampaign: ticketSale(TICKET_SALES.past),
  }),
  event(EVENTS.jukeJoint, {
    category: "concert",
    priceText: "$12",
    venue: venueRef(JUKE_JOINT.id),
    body: body(`The ${EVENTS.jukeJoint.title} in full.`),
  }),
];
