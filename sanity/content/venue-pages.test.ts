// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isConfigured: true,
  connection: vi.fn(async () => {}),
  sanityFetch: vi.fn(),
  getDynamicFetchOptions: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
// next-sanity/live only runs in React Server Components (see ../live.test.ts).
vi.mock("../live", () => ({
  sanityFetch: mocks.sanityFetch,
  getDynamicFetchOptions: mocks.getDynamicFetchOptions,
}));
vi.mock("../env", () => ({
  get isConfigured() {
    return mocks.isConfigured;
  },
}));

const { VENUE_PAGES_QUERY, VENUE_QUERY, getVenue, listVenuePages, parseVenue, parseVenuePages } =
  await import("./venue-pages");

/** `text` followed by invisible edit markers, as a preview sends it (@vercel/stega's encoding). */
function withEditMarker(text: string): string {
  const digits = [0x200b, 0x200c, 0x200d, 0xfeff].map((code) => String.fromCharCode(code));
  const bytes = new TextEncoder().encode(JSON.stringify({ origin: "sanity.io", href: "/studio" }));
  const marker = [...bytes]
    .map((byte) => [6, 4, 2, 0].map((shift) => digits[(byte >> shift) & 3]).join(""))
    .join("");
  return `${text}${digits[0].repeat(4)}${marker}`;
}

/** In the Directory entry's booking contact: no venue answer may hold it. */
const CONTACT_MARKER = "CONTACT-ONLY-5e1a";

const slug = (current: string) => ({ _type: "slug", current });
const DATASET = [
  {
    _id: "venue-old-mill",
    _type: "venue",
    _updatedAt: "2026-12-01T10:00:00Z",
    name: "Old Mill Music Hall",
    slug: slug("old-mill-music-hall"),
    address: "410 Mill Street\nRiverbend",
    mapUrl: "https://example.com/map/old-mill",
  },
  {
    _id: "venue-bluebird",
    _type: "venue",
    _updatedAt: "2026-12-02T10:00:00Z",
    name: "The Bluebird Lounge",
    slug: slug("bluebird-lounge"),
  },
  // Made before venues had web addresses (backlog V-3): no page until an editor gives it one.
  { _id: "venue-riverside", _type: "venue", name: "The Riverside Tap", address: "22 Front St" },
  // Not named yet: no page either.
  { _id: "venue-unnamed", _type: "venue", slug: slug("unnamed") },
  {
    _id: "entry-old-mill",
    _type: "directoryEntry",
    venue: { _type: "reference", _ref: "venue-old-mill" },
    features: ["house-pa"],
    bookingContact: { name: `Sam Ortega ${CONTACT_MARKER}` },
  },
  // A page and an event with the same web address: a venue's page shows only a venue.
  { _id: "page-bluebird", _type: "page", title: "Not a venue", slug: slug("bluebird-lounge") },
  event("jam", "everyone", "venue-old-mill"),
];

/** An event for `audience` at `venue`, at the Old Mill's web address. */
function event(id: string, audience: string | undefined, venue: string) {
  return {
    _id: `event-${id}`,
    _type: "event",
    title: "Friday jam",
    slug: slug("old-mill-music-hall"),
    ...(audience && { visibility: { _type: "visibility", audience } }),
    venue: { _type: "reference", _ref: venue },
  };
}

async function run(
  query: string,
  params: Record<string, unknown> = {},
  more: object[] = [],
): Promise<unknown> {
  const dataset = [...DATASET, ...more];
  return (await evaluate(parse(query), { dataset, params })).get();
}

describe("VENUE_QUERY", () => {
  it("finds the venue with the web address, with its own public fields only", async () => {
    const result = await run(VENUE_QUERY, { slug: "old-mill-music-hall" });
    expect(result).toEqual({
      _id: "venue-old-mill",
      name: "Old Mill Music Hall",
      address: "410 Mill Street\nRiverbend",
      mapUrl: "https://example.com/map/old-mill",
    });
    expect(JSON.stringify(result)).not.toContain(CONTACT_MARKER);
    // It reads the venue alone: no reference is followed, so no other document comes into it.
    expect(VENUE_QUERY).not.toContain("->");
    expect(VENUE_QUERY).not.toContain("...");
  });

  it("finds nothing for an address no venue has, or a page's or an event's", async () => {
    expect(await run(VENUE_QUERY, { slug: "riverside-tap" })).toBeNull();
    expect(await run(VENUE_QUERY, { slug: "" })).toBeNull();
    // A page with the same address doesn't get in the way.
    expect(await run(VENUE_QUERY, { slug: "bluebird-lounge" })).toEqual({
      _id: "venue-bluebird",
      name: "The Bluebird Lounge",
      address: null,
      mapUrl: null,
    });
  });
});

describe("VENUE_PAGES_QUERY", () => {
  const oldMill = { slug: "old-mill-music-hall", _updatedAt: "2026-12-01T10:00:00Z" };
  const bluebird = { slug: "bluebird-lounge", _updatedAt: "2026-12-02T10:00:00Z" };

  it("lists the venues events for everyone are at, by address, with when each changed", async () => {
    expect(
      await run(VENUE_PAGES_QUERY, {}, [
        event("duo", "everyone", "venue-bluebird"),
        event("duo-again", "everyone", "venue-bluebird"),
        // No web address, or no name: no page to list.
        event("tap", "everyone", "venue-riverside"),
        event("unnamed", "everyone", "venue-unnamed"),
      ]),
    ).toEqual([bluebird, oldMill]);
  });

  it("leaves out a venue only the members' directory or a members-only event names", async () => {
    expect(
      await run(VENUE_PAGES_QUERY, {}, [
        {
          _id: "e",
          _type: "directoryEntry",
          venue: { _type: "reference", _ref: "venue-bluebird" },
        },
        event("social", "members", "venue-bluebird"),
        event("artists", "levels", "venue-bluebird"),
        event("unknown", undefined, "venue-bluebird"),
      ]),
    ).toEqual([oldMill]);
  });
});

describe("parseVenue", () => {
  it("turns the answer into the venue", () => {
    expect(
      parseVenue({
        _id: "venue-old-mill",
        name: "Old Mill Music Hall",
        address: "410 Mill Street",
        mapUrl: "https://example.com/map/old-mill",
      }),
    ).toEqual({
      id: "venue-old-mill",
      name: "Old Mill Music Hall",
      address: "410 Mill Street",
      mapUrl: "https://example.com/map/old-mill",
    });
  });

  it("keeps a preview's edit markers on the text it shows, and none on the ID or the map link", () => {
    const name = withEditMarker("Old Mill Music Hall");
    const address = withEditMarker("410 Mill Street");
    expect(
      parseVenue({
        _id: withEditMarker("venue-old-mill"),
        name,
        address,
        mapUrl: withEditMarker("https://example.com/map/old-mill"),
      }),
    ).toEqual({ id: "venue-old-mill", name, address, mapUrl: "https://example.com/map/old-mill" });
  });

  it("leaves out an empty address or map link", () => {
    for (const blank of [null, undefined, "", "  ", 12]) {
      const venue = parseVenue({ _id: "v", name: "Hall", address: blank, mapUrl: blank });
      expect(venue, String(blank)).toEqual({ id: "v", name: "Hall" });
    }
  });

  it("gives null with no venue, no ID or no name", () => {
    for (const data of [
      null,
      undefined,
      "venue",
      [{ _id: "v", name: "Hall" }],
      { name: "Hall" },
      { _id: "v" },
      { _id: "v", name: "  " },
      { _id: " ", name: "Hall" },
      { _id: "v", name: withEditMarker("") },
    ]) {
      expect(parseVenue(data), JSON.stringify(data)).toBeNull();
    }
  });
});

describe("parseVenuePages", () => {
  it("takes each venue's web address and when it changed, skipping one without an address", () => {
    expect(
      parseVenuePages([
        { slug: "old-mill-music-hall", _updatedAt: "2026-12-01T10:00:00Z" },
        { slug: "bluebird-lounge", _updatedAt: null },
        { slug: " " },
        { slug: null },
        null,
        "riverside",
      ]),
    ).toEqual([
      { slug: "old-mill-music-hall", updatedAt: "2026-12-01T10:00:00Z" },
      { slug: "bluebird-lounge" },
    ]);
    expect(parseVenuePages(null)).toEqual([]);
    expect(parseVenuePages({ slug: "old-mill-music-hall" })).toEqual([]);
  });
});

describe("getVenue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isConfigured = true;
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "published", stega: false });
  });

  it("asks Sanity for the venue at request time, as published", async () => {
    mocks.sanityFetch.mockResolvedValue({
      data: { _id: "venue-old-mill", name: "Old Mill Music Hall", address: null, mapUrl: null },
    });
    await expect(getVenue("old-mill-music-hall")).resolves.toEqual({
      id: "venue-old-mill",
      name: "Old Mill Music Hall",
    });
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: VENUE_QUERY,
      params: { slug: "old-mill-music-hall" },
      perspective: "published",
      stega: false,
    });
    expect(mocks.connection).toHaveBeenCalledTimes(1);
  });

  it("follows a preview's perspective, so an editor sees a draft venue's page", async () => {
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "drafts", stega: true });
    mocks.sanityFetch.mockResolvedValue({ data: null });
    await expect(getVenue("draft-hall")).resolves.toBeNull();
    expect(mocks.sanityFetch).toHaveBeenCalledWith(
      expect.objectContaining({ perspective: "drafts", stega: true }),
    );
  });

  it("reads nothing without a Sanity project", async () => {
    mocks.isConfigured = false;
    await expect(getVenue("old-mill-music-hall")).resolves.toBeNull();
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });
});

describe("listVenuePages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isConfigured = true;
    // A preview never changes the sitemap.
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "drafts", stega: true });
  });

  it("reads the published venues, without edit markers, whoever asks", async () => {
    mocks.sanityFetch.mockResolvedValue({ data: [{ slug: "old-mill-music-hall" }] });
    await expect(listVenuePages()).resolves.toEqual([{ slug: "old-mill-music-hall" }]);
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: VENUE_PAGES_QUERY,
      perspective: "published",
      stega: false,
    });
    expect(mocks.getDynamicFetchOptions).not.toHaveBeenCalled();
  });

  it("reads nothing without a Sanity project", async () => {
    mocks.isConfigured = false;
    await expect(listVenuePages()).resolves.toEqual([]);
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });
});
