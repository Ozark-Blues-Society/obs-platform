// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/lib/members/access";
import type { MembershipLevel } from "@/sanity/schemas/options";

const mocks = vi.hoisted(() => ({
  isConfigured: true,
  connection: vi.fn(async () => {}),
  sanityFetch: vi.fn(),
  getDynamicFetchOptions: vi.fn(),
  getViewer: vi.fn(),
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
vi.mock("@/lib/members/viewer", () => ({ getViewer: mocks.getViewer }));

const {
  DIRECTORY_QUERY,
  VENUE_NOTES_QUERY,
  getVenueNotes,
  listDirectory,
  parseDirectory,
  parseVenueNotes,
} = await import("./directory");

const LEVELS = ["individual", "artist", "sponsor"] as const;

/** In the fields the board dropped (decision 0041), still stored on an entry: for nobody. */
const DROPPED_MARKER = "DROPPED-FIELD-91c4";

/** `text` followed by invisible edit markers, as a preview sends it (@vercel/stega's encoding). */
function withEditMarker(text: string): string {
  const digits = [0x200b, 0x200c, 0x200d, 0xfeff].map((code) => String.fromCharCode(code));
  const bytes = new TextEncoder().encode(JSON.stringify({ origin: "sanity.io", href: "/studio" }));
  const marker = [...bytes]
    .map((byte) => [6, 4, 2, 0].map((shift) => digits[(byte >> shift) & 3]).join(""))
    .join("");
  return `${text}${digits[0].repeat(4)}${marker}`;
}

const DATASET = [
  {
    _id: "venue-old-mill",
    _type: "venue",
    name: "Old Mill Music Hall",
    slug: { _type: "slug", current: "old-mill-music-hall" },
    address: "1 Mill St",
  },
  // No web address yet, so no page of its own (backlog V-3).
  { _id: "venue-bluebird", _type: "venue", name: "The Bluebird Lounge", address: "2 Elm St" },
  {
    _id: "entry-old-mill",
    _type: "directoryEntry",
    _createdAt: "2026-12-01T00:00:00Z",
    venue: { _type: "reference", _ref: "venue-old-mill" },
    features: ["house-pa", "other"],
    notes: "Sound tech provided",
    capacity: `350 ${DROPPED_MARKER}`,
    pay: `Door split ${DROPPED_MARKER}`,
    bookingContact: {
      name: "Sam Ortega",
      email: `${DROPPED_MARKER}@example.com`,
      phone: "(479) 555-0100",
    },
  },
  {
    _id: "entry-bluebird",
    _type: "directoryEntry",
    venue: { _type: "reference", _ref: "venue-bluebird" },
  },
  // Not finished yet: no venue picked.
  { _id: "entry-no-venue", _type: "directoryEntry", features: ["outdoor"] },
  // An event at the Old Mill: its venue is public, and holds nothing from the entry.
  {
    _id: "event-jam",
    _type: "event",
    title: "Friday jam",
    venue: { _type: "reference", _ref: "venue-old-mill" },
  },
];

async function run(
  query: string,
  params: Record<string, unknown>,
  dataset: object[] = DATASET,
): Promise<unknown> {
  return (await evaluate(parse(query), { dataset, params })).get();
}

describe("DIRECTORY_QUERY", () => {
  it("gives nothing to anyone without an active membership", async () => {
    expect(await run(DIRECTORY_QUERY, { memberLevel: null })).toEqual([]);
    // Left out by mistake, too.
    expect(await run(DIRECTORY_QUERY, {})).toEqual([]);
  });

  it("gives active members, at every level, each venue with the board's fields only", async () => {
    for (const memberLevel of LEVELS) {
      const result = await run(DIRECTORY_QUERY, { memberLevel });
      expect(result, memberLevel).toEqual([
        {
          _id: "entry-old-mill",
          venue: { name: "Old Mill Music Hall", address: "1 Mill St", slug: "old-mill-music-hall" },
          phone: "(479) 555-0100",
          contactName: "Sam Ortega",
          features: ["house-pa", "other"],
          notes: "Sound tech provided",
        },
        {
          _id: "entry-bluebird",
          venue: { name: "The Bluebird Lounge", address: "2 Elm St", slug: null },
          phone: null,
          contactName: null,
          features: null,
          notes: null,
        },
      ]);
      expect(JSON.stringify(result)).not.toContain(DROPPED_MARKER);
    }
  });

  it("takes only the venue's name, address and web address from the venue", () => {
    expect(DIRECTORY_QUERY).toContain('"venue": venue->{ name, address, "slug": slug.current }');
    expect(DIRECTORY_QUERY).not.toContain("...");
  });
});

describe("VENUE_NOTES_QUERY", () => {
  const notes = (params: Record<string, unknown>) =>
    run(VENUE_NOTES_QUERY, params, [
      // A second entry for the Old Mill, made later by mistake: the page takes the first one.
      {
        _id: "entry-old-mill-again",
        _type: "directoryEntry",
        _createdAt: "2026-12-02T00:00:00Z",
        venue: { _type: "reference", _ref: "venue-old-mill" },
        features: ["seasonal"],
      },
      ...DATASET,
    ]);

  it("gives an active member the notes on a venue's entry, and never the booking contact", async () => {
    for (const memberLevel of LEVELS) {
      expect(await notes({ venue: "venue-old-mill", memberLevel }), memberLevel).toEqual({
        features: ["house-pa", "other"],
        notes: "Sound tech provided",
      });
    }
    expect(VENUE_NOTES_QUERY).not.toContain("bookingContact");
    expect(VENUE_NOTES_QUERY).not.toContain("...");
  });

  it("gives nothing to anyone without an active membership", async () => {
    expect(await notes({ venue: "venue-old-mill", memberLevel: null })).toBeNull();
    expect(await notes({ venue: "venue-old-mill" })).toBeNull();
  });

  it("gives nothing for a venue without an entry, or for an entry's own ID", async () => {
    const memberLevel = "artist";
    expect(await notes({ venue: "venue-riverside", memberLevel })).toBeNull();
    expect(await notes({ venue: "entry-old-mill", memberLevel })).toBeNull();
  });
});

describe("an event's venue", () => {
  it("holds nothing from the directory, so an event page can't show it", async () => {
    // How events read their venue (backlog P-2): the venue holds only public fields, and the rest
    // sits on the Directory entry, which points at the venue, not the other way round.
    const result = await run(
      '*[_type == "event"]{ title, "venue": venue->{ name, address, mapUrl } }',
      {},
    );
    expect(result).toEqual([
      {
        title: "Friday jam",
        venue: { name: "Old Mill Music Hall", address: "1 Mill St", mapUrl: null },
      },
    ]);
  });
});

describe("parseDirectory", () => {
  const entry = (overrides: object = {}) => ({
    _id: "entry-1",
    venue: { name: "Old Mill Music Hall", address: "410 Mill Street, Riverbend" },
    phone: "(479) 555-0100",
    contactName: "Sam Ortega",
    features: ["house-pa"],
    notes: null,
    ...overrides,
  });

  it("turns entries into rows by venue name, ignoring case, with the board's fields only", () => {
    const rows = parseDirectory([
      entry({ _id: "e-3", venue: { name: "the Riverside Tap" } }),
      entry({ _id: "e-1", venue: { name: "Bluebird Lounge" } }),
      entry({ _id: "e-2", capacity: "350", pay: "Door split", email: "sam@example.com" }),
    ]);
    expect(rows.map((row) => row.id)).toEqual(["e-1", "e-2", "e-3"]);
    expect(rows[1]).toEqual({
      id: "e-2",
      venue: "Old Mill Music Hall",
      address: "410 Mill Street, Riverbend",
      phone: "(479) 555-0100",
      contactName: "Sam Ortega",
      notes: "House PA",
    });
  });

  it("keeps the venue's web address without edit markers, and none when it has none", () => {
    const [row] = parseDirectory([
      entry({ venue: { name: "Old Mill Music Hall", slug: withEditMarker("old-mill") } }),
    ]);
    expect(row.slug).toBe("old-mill");
    for (const slug of [undefined, null, " ", 12]) {
      const [other] = parseDirectory([entry({ venue: { name: "Old Mill Music Hall", slug } })]);
      expect(other, String(slug)).not.toHaveProperty("slug");
    }
  });

  it("has no address, phone or contact name where there's none", () => {
    for (const blank of [undefined, null, " ", 12]) {
      const [row] = parseDirectory([
        entry({
          venue: { name: "Old Mill Music Hall", address: blank },
          phone: blank,
          contactName: blank,
        }),
      ]);
      expect(row.address, String(blank)).toBeUndefined();
      expect(row.phone, String(blank)).toBeUndefined();
      expect(row.contactName, String(blank)).toBeUndefined();
    }
  });

  it("skips entries without a venue name, and answers that aren't a list of entries", () => {
    expect(
      parseDirectory([
        entry({ venue: null }),
        entry({ venue: { name: "  " } }),
        entry({ _id: null }),
        "not an entry",
        null,
      ]),
    ).toEqual([]);
    expect(parseDirectory(null)).toEqual([]);
    expect(parseDirectory({ _id: "entry-1" })).toEqual([]);
  });

  it("keeps a preview's edit markers on text, and sorts by the text without them", () => {
    const marked = withEditMarker("Zydeco Hall");
    const rows = parseDirectory([
      entry({ _id: "e-z", venue: { name: marked }, phone: withEditMarker("(479) 555-0177") }),
      entry({ _id: "e-a", venue: { name: withEditMarker("Acoustic Barn") } }),
    ]);
    expect(rows.map((row) => row.id)).toEqual(["e-a", "e-z"]);
    expect(rows[1].venue).toBe(marked);
    expect(rows[1].phone).toBe(withEditMarker("(479) 555-0177"));
  });
});

describe("an entry's notes", () => {
  it("are what's ticked, in the board's order, then the Other text", () => {
    expect(
      parseVenueNotes({
        features: ["other", "all-ages", "smoking", "outdoor", "seasonal", "house-pa"],
        notes: "Acoustic and duo acts only",
      }),
    ).toBe("House PA · Seasonal · Outdoor · Smoking venue · All ages · Acoustic and duo acts only");
    expect(parseVenueNotes({ features: ["outdoor"], notes: null })).toBe("Outdoor");
  });

  it("have the Other text only while Other is ticked, and never the word Other", () => {
    expect(parseVenueNotes({ features: ["house-pa"], notes: "Old text" })).toBe("House PA");
    expect(parseVenueNotes({ features: null, notes: "Old text" })).toBeNull();
    // A preview of a draft where the text isn't written yet.
    expect(parseVenueNotes({ features: ["house-pa", "other"], notes: " " })).toBe("House PA");
    expect(parseVenueNotes({ features: ["other"], notes: null })).toBeNull();
  });

  it("read ticks through a preview's edit markers, and keep the text's own", () => {
    const text = withEditMarker("Load in at 5");
    expect(
      parseVenueNotes({ features: ["seasonal", "other"].map(withEditMarker), notes: text }),
    ).toBe(`Seasonal · ${text}`);
  });

  it("leave out values that aren't choices, and are null for anything that isn't an entry", () => {
    expect(parseVenueNotes({ features: ["karaoke", null, 3, "outdoor"] })).toBe("Outdoor");
    for (const data of [null, undefined, {}, "outdoor", ["outdoor"], { features: "outdoor" }]) {
      expect(parseVenueNotes(data), JSON.stringify(data)).toBeNull();
    }
  });
});

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const member = (level: MembershipLevel | null, expiresAt: string | null) =>
  ({
    kind: "member",
    userId: "00000000-0000-4000-8100-000000000018",
    level,
    expiresAt,
  }) satisfies Viewer;

/** Everyone who isn't an active member, and why the directory is locked for them. */
const LOCKED_OUT: [Viewer, "sign-in" | "join" | "renew"][] = [
  [{ kind: "visitor" }, "sign-in"],
  [member(null, null), "join"],
  [member("individual", inDays(-120)), "renew"],
  [member("artist", inDays(-1)), "renew"],
  [member("sponsor", new Date(Date.now() - 1000).toISOString()), "renew"],
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isConfigured = true;
  mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "published", stega: false });
});

describe("listDirectory", () => {
  const ANSWER = [
    {
      _id: "entry-old-mill",
      venue: { name: "Old Mill Music Hall", address: "1 Mill St" },
      phone: "(479) 555-0100",
      contactName: "Sam Ortega",
      features: ["outdoor"],
    },
  ];
  const ROWS = [
    {
      id: "entry-old-mill",
      venue: "Old Mill Music Hall",
      address: "1 Mill St",
      phone: "(479) 555-0100",
      contactName: "Sam Ortega",
      notes: "Outdoor",
    },
  ];

  it("gives anyone without an active membership no rows, and says why, without asking Sanity", async () => {
    // Were Sanity asked, this is what would come back; in a preview too.
    mocks.sanityFetch.mockResolvedValue({ data: ANSWER });
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "drafts", stega: true });
    for (const [viewer, reason] of LOCKED_OUT) {
      mocks.getViewer.mockResolvedValueOnce(viewer);
      expect(await listDirectory(), JSON.stringify(viewer)).toEqual({
        access: { allowed: false, reason },
        entries: [],
      });
    }
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
    // Decided for each request, never while the page is built.
    expect(mocks.connection).toHaveBeenCalledTimes(LOCKED_OUT.length);
  });

  it.each(LEVELS)("gives an active member the rows, asking with their level: %s", async (level) => {
    mocks.getViewer.mockResolvedValue(member(level, inDays(30)));
    mocks.sanityFetch.mockResolvedValue({ data: ANSWER });
    await expect(listDirectory()).resolves.toEqual({ access: { allowed: true }, entries: ROWS });
    expect(mocks.sanityFetch).toHaveBeenCalledExactlyOnceWith({
      query: DIRECTORY_QUERY,
      params: { memberLevel: level },
      perspective: "published",
      stega: false,
    });
  });

  it("follows a preview's perspective for an active member", async () => {
    mocks.getViewer.mockResolvedValue(member("sponsor", inDays(3)));
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "drafts", stega: true });
    mocks.sanityFetch.mockResolvedValue({ data: [] });
    await expect(listDirectory()).resolves.toEqual({ access: { allowed: true }, entries: [] });
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: DIRECTORY_QUERY,
      params: { memberLevel: "sponsor" },
      perspective: "drafts",
      stega: true,
    });
  });

  it("reads nothing without a Sanity project", async () => {
    mocks.isConfigured = false;
    mocks.getViewer.mockResolvedValue(member("artist", inDays(30)));
    await expect(listDirectory()).resolves.toEqual({ access: { allowed: true }, entries: [] });
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });
});

describe("getVenueNotes", () => {
  it("gives anyone without an active membership nothing, without asking Sanity", async () => {
    mocks.sanityFetch.mockResolvedValue({ data: { features: ["outdoor"] } });
    for (const [viewer] of LOCKED_OUT) {
      mocks.getViewer.mockResolvedValueOnce(viewer);
      expect(await getVenueNotes("venue-old-mill"), JSON.stringify(viewer)).toBeNull();
    }
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
    expect(mocks.connection).toHaveBeenCalledTimes(LOCKED_OUT.length);
  });

  it.each(LEVELS)("gives an active member the venue's notes: %s", async (level) => {
    mocks.getViewer.mockResolvedValue(member(level, inDays(30)));
    mocks.sanityFetch.mockResolvedValue({
      data: { features: ["outdoor"], notes: null, bookingContact: { name: "Sam Ortega" } },
    });
    await expect(getVenueNotes("venue-old-mill")).resolves.toBe("Outdoor");
    expect(mocks.sanityFetch).toHaveBeenCalledExactlyOnceWith({
      query: VENUE_NOTES_QUERY,
      params: { venue: "venue-old-mill", memberLevel: level },
      perspective: "published",
      stega: false,
    });
  });

  it("is null for a venue without an entry, and without a Sanity project", async () => {
    mocks.getViewer.mockResolvedValue(member("artist", inDays(30)));
    mocks.sanityFetch.mockResolvedValue({ data: null });
    await expect(getVenueNotes("venue-old-mill")).resolves.toBeNull();
    expect(mocks.sanityFetch).toHaveBeenCalledTimes(1);
    mocks.isConfigured = false;
    await expect(getVenueNotes("venue-old-mill")).resolves.toBeNull();
    expect(mocks.sanityFetch).toHaveBeenCalledTimes(1);
  });
});
