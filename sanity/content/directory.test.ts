// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/lib/members/access";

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
  VENUE_DETAILS_QUERY,
  getVenueDetails,
  listDirectory,
  parseDirectory,
  parseVenueDetails,
} = await import("./directory");

/** In every booking contact field: no answer for someone who may not see contacts holds it. */
const CONTACT_MARKER = "CONTACT-ONLY-91c4";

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
    venue: { _type: "reference", _ref: "venue-old-mill" },
    capacity: "350",
    pay: "Door split",
    notes: "Sound tech provided",
    bookingContact: {
      name: `Sam Ortega ${CONTACT_MARKER}`,
      email: `booking-${CONTACT_MARKER}@example.com`,
      phone: `(479) 555-0100 ${CONTACT_MARKER}`,
    },
  },
  {
    _id: "entry-bluebird",
    _type: "directoryEntry",
    venue: { _type: "reference", _ref: "venue-bluebird" },
    capacity: "80",
  },
  // Not finished yet: no venue picked.
  { _id: "entry-no-venue", _type: "directoryEntry", capacity: "12" },
  // An event at the Old Mill: its venue is public, and holds no contact.
  {
    _id: "event-jam",
    _type: "event",
    title: "Friday jam",
    venue: { _type: "reference", _ref: "venue-old-mill" },
  },
];

async function run(query: string, params: Record<string, unknown>): Promise<unknown> {
  return (await evaluate(parse(query), { dataset: DATASET, params })).get();
}

describe("DIRECTORY_QUERY", () => {
  it("gives everyone without an active membership what Individual members get", async () => {
    // The venues, their addresses and details are public (decision 0024).
    const result = await run(DIRECTORY_QUERY, { memberLevel: null });
    expect(result).toEqual(await run(DIRECTORY_QUERY, { memberLevel: "individual" }));
    expect(result).toHaveLength(2);
  });

  it("gives Individual members the venues and their details, with no booking contact", async () => {
    const result = await run(DIRECTORY_QUERY, { memberLevel: "individual" });
    expect(result).toEqual([
      {
        _id: "entry-old-mill",
        venue: { name: "Old Mill Music Hall", address: "1 Mill St", slug: "old-mill-music-hall" },
        capacity: "350",
        pay: "Door split",
        notes: "Sound tech provided",
        bookingContact: null,
      },
      {
        _id: "entry-bluebird",
        venue: { name: "The Bluebird Lounge", address: "2 Elm St", slug: null },
        capacity: "80",
        pay: null,
        notes: null,
        bookingContact: null,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(CONTACT_MARKER);
  });

  it("adds the booking contact for Band, Business and Sponsor members", async () => {
    for (const memberLevel of ["band", "business", "sponsor"]) {
      const result = (await run(DIRECTORY_QUERY, { memberLevel })) as {
        bookingContact: unknown;
      }[];
      expect(
        result.map((entry) => entry.bookingContact),
        memberLevel,
      ).toEqual([
        {
          name: `Sam Ortega ${CONTACT_MARKER}`,
          email: `booking-${CONTACT_MARKER}@example.com`,
          phone: `(479) 555-0100 ${CONTACT_MARKER}`,
        },
        null,
      ]);
    }
  });

  it("gives no level, or an unknown one, no contacts", async () => {
    for (const memberLevel of [null, "family", "Band", ""]) {
      const result = await run(DIRECTORY_QUERY, { memberLevel });
      expect(JSON.stringify(result), String(memberLevel)).not.toContain(CONTACT_MARKER);
    }
  });

  it("takes only the venue's name, address and web address from the venue", () => {
    expect(DIRECTORY_QUERY).toContain('"venue": venue->{ name, address, "slug": slug.current }');
    expect(DIRECTORY_QUERY).not.toContain("...");
  });
});

describe("VENUE_DETAILS_QUERY", () => {
  const dataset = [
    ...DATASET,
    // A second entry for the Old Mill, made later by mistake: the page takes the first one.
    {
      _id: "entry-old-mill-again",
      _type: "directoryEntry",
      _createdAt: "2026-12-02T00:00:00Z",
      venue: { _type: "reference", _ref: "venue-old-mill" },
      capacity: "999",
      bookingContact: { name: `Someone else ${CONTACT_MARKER}` },
    },
  ].map((doc) =>
    doc._id === "entry-old-mill" ? { ...doc, _createdAt: "2026-12-01T00:00:00Z" } : doc,
  );
  const details = async (params: Record<string, unknown>) =>
    (await evaluate(parse(VENUE_DETAILS_QUERY), { dataset, params })).get();

  it("gives a venue's page its entry's public details, and never the booking contact", async () => {
    // The same for everyone: it takes no level, and a level passed anyway changes nothing.
    for (const memberLevel of [undefined, null, "band", "sponsor"]) {
      const result = await details({ venue: "venue-old-mill", memberLevel });
      expect(result, String(memberLevel)).toEqual({
        capacity: "350",
        pay: "Door split",
        notes: "Sound tech provided",
      });
      expect(JSON.stringify(result)).not.toContain(CONTACT_MARKER);
    }
    expect(VENUE_DETAILS_QUERY).not.toContain("bookingContact");
    expect(VENUE_DETAILS_QUERY).not.toContain("...");
  });

  it("gives nothing for a venue without an entry, or for an entry's own ID", async () => {
    expect(await details({ venue: "venue-riverside" })).toBeNull();
    expect(await details({ venue: "entry-old-mill" })).toBeNull();
    expect(await details({ venue: "venue-bluebird" })).toEqual({
      capacity: "80",
      pay: null,
      notes: null,
    });
  });
});

describe("parseVenueDetails", () => {
  it("takes the capacity, pay and notes only, whatever else Sanity sent", () => {
    const parsed = parseVenueDetails({
      capacity: "350",
      pay: "Door split",
      notes: withEditMarker("Sound tech provided"),
      bookingContact: { name: "Sam Ortega" },
      venue: { name: "Old Mill Music Hall" },
    });
    expect(parsed).toEqual({
      capacity: "350",
      pay: "Door split",
      notes: withEditMarker("Sound tech provided"),
    });
    expect(JSON.stringify(parsed)).not.toContain("Sam Ortega");
  });

  it("leaves out what's blank, and gives null when nothing is left", () => {
    expect(parseVenueDetails({ capacity: "80", pay: " ", notes: null })).toEqual({
      capacity: "80",
    });
    for (const data of [null, undefined, {}, { capacity: "  " }, "350", [{ capacity: "350" }]]) {
      expect(parseVenueDetails(data), JSON.stringify(data)).toBeNull();
    }
  });
});

describe("an event's venue", () => {
  it("holds no booking contact, so an event page can't show one", async () => {
    // How events read their venue (backlog P-2): the venue holds only public fields, and the
    // contact sits on the Directory entry, which points at the venue, not the other way round.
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
    expect(JSON.stringify(result)).not.toContain(CONTACT_MARKER);
  });
});

describe("parseDirectory", () => {
  const entry = (overrides: object = {}) => ({
    _id: "entry-1",
    venue: { name: "Old Mill Music Hall", address: "410 Mill Street, Riverbend" },
    capacity: "350",
    pay: "Door split",
    notes: "Sound tech provided",
    bookingContact: { name: "Sam Ortega", email: "booking@example.com", phone: null },
    ...overrides,
  });

  it("turns entries into rows by venue name, ignoring case", () => {
    const rows = parseDirectory(
      [
        entry({ _id: "e-3", venue: { name: "the Riverside Tap" } }),
        entry({ _id: "e-1", venue: { name: "Bluebird Lounge" } }),
        entry({ _id: "e-2" }),
      ],
      true,
    );
    expect(rows.map((row) => row.id)).toEqual(["e-1", "e-2", "e-3"]);
    expect(rows[1]).toEqual({
      id: "e-2",
      venue: "Old Mill Music Hall",
      address: "410 Mill Street, Riverbend",
      capacity: "350",
      pay: "Door split",
      notes: "Sound tech provided",
      contact: { name: "Sam Ortega", email: "booking@example.com" },
    });
  });

  it("leaves booking contacts out unless they're for this viewer, whatever Sanity sent", () => {
    const [row] = parseDirectory([entry()], false);
    expect(row.contact).toBeUndefined();
    expect(JSON.stringify(row)).not.toContain("Sam Ortega");
    expect(row.address).toBe("410 Mill Street, Riverbend");
  });

  it("keeps the venue's web address without edit markers, and none when it has none", () => {
    const [row] = parseDirectory(
      [entry({ venue: { name: "Old Mill Music Hall", slug: withEditMarker("old-mill") } })],
      true,
    );
    expect(row.slug).toBe("old-mill");
    for (const slug of [undefined, null, " ", 12]) {
      const [other] = parseDirectory(
        [entry({ venue: { name: "Old Mill Music Hall", slug } })],
        true,
      );
      expect(other.slug, String(slug)).toBeUndefined();
      expect(other).not.toHaveProperty("slug");
    }
  });

  it("has no address for a venue without one", () => {
    for (const address of [undefined, null, " ", 12]) {
      const [row] = parseDirectory(
        [entry({ venue: { name: "Old Mill Music Hall", address } })],
        true,
      );
      expect(row.address, String(address)).toBeUndefined();
    }
  });

  it("has no contact for an entry whose contact is empty", () => {
    for (const bookingContact of [null, {}, { name: " ", email: "", phone: null }]) {
      const [row] = parseDirectory([entry({ bookingContact })], true);
      expect(row.contact, JSON.stringify(bookingContact)).toBeUndefined();
    }
  });

  it("skips entries without a venue name, and answers that aren't a list of entries", () => {
    expect(
      parseDirectory(
        [
          entry({ venue: null }),
          entry({ venue: { name: "  " } }),
          entry({ _id: null }),
          "not an entry",
          null,
        ],
        true,
      ),
    ).toEqual([]);
    expect(parseDirectory(null, true)).toEqual([]);
    expect(parseDirectory({ _id: "entry-1" }, true)).toEqual([]);
  });

  it("keeps a preview's edit markers on text, and sorts by the text without them", () => {
    const marked = withEditMarker("Zydeco Hall");
    const rows = parseDirectory(
      [
        entry({ _id: "e-z", venue: { name: marked }, notes: withEditMarker("Notes") }),
        entry({ _id: "e-a", venue: { name: withEditMarker("Acoustic Barn") } }),
      ],
      true,
    );
    expect(rows.map((row) => row.id)).toEqual(["e-a", "e-z"]);
    expect(rows[1].venue).toBe(marked);
    expect(rows[1].notes).toBe(withEditMarker("Notes"));
  });
});

/** An answer from Sanity with a booking contact in it, as if the query had selected one. */
const OLD_MILL_ANSWER = {
  _id: "entry-old-mill",
  venue: { name: "Old Mill Music Hall", address: "1 Mill St" },
  bookingContact: { name: "Sam Ortega" },
};

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const member = (level: "individual" | "band" | "sponsor" | null, expiresAt: string | null) =>
  ({
    kind: "member",
    userId: "00000000-0000-4000-8100-000000000018",
    level,
    expiresAt,
  }) satisfies Viewer;

describe("listDirectory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isConfigured = true;
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "published", stega: false });
  });

  it("gives everyone without an active membership the rows, never a contact", async () => {
    const cases: [Viewer, boolean][] = [
      [{ kind: "visitor" }, true],
      [member(null, null), false],
      [member("band", inDays(-1)), false],
      [member("sponsor", new Date(Date.now() - 1000).toISOString()), false],
    ];
    // Even if Sanity sent a contact: the loader drops it again.
    mocks.sanityFetch.mockResolvedValue({ data: [OLD_MILL_ANSWER] });
    for (const [viewer, visitor] of cases) {
      mocks.getViewer.mockResolvedValueOnce(viewer);
      const directory = await listDirectory();
      expect(directory, JSON.stringify(viewer)).toEqual({
        contacts: false,
        visitor,
        entries: [{ id: "entry-old-mill", venue: "Old Mill Music Hall", address: "1 Mill St" }],
      });
      expect(JSON.stringify(directory)).not.toContain("Sam Ortega");
    }
    // Asked as nobody's level: the query then selects no contact.
    expect(mocks.sanityFetch).toHaveBeenCalledTimes(cases.length);
    for (const [args] of mocks.sanityFetch.mock.calls) {
      expect(args).toEqual({
        query: DIRECTORY_QUERY,
        params: { memberLevel: null },
        perspective: "published",
        stega: false,
      });
    }
    expect(mocks.connection).toHaveBeenCalledTimes(cases.length);
  });

  it("asks Sanity with the member's level, and keeps the contacts for Band and up", async () => {
    mocks.getViewer.mockResolvedValue(member("band", inDays(30)));
    mocks.sanityFetch.mockResolvedValue({ data: [OLD_MILL_ANSWER] });
    await expect(listDirectory()).resolves.toEqual({
      contacts: true,
      visitor: false,
      entries: [
        {
          id: "entry-old-mill",
          venue: "Old Mill Music Hall",
          address: "1 Mill St",
          capacity: undefined,
          pay: undefined,
          notes: undefined,
          contact: { name: "Sam Ortega" },
        },
      ],
    });
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: DIRECTORY_QUERY,
      params: { memberLevel: "band" },
      perspective: "published",
      stega: false,
    });
  });

  it("drops contacts for an Individual member even if Sanity sent some", async () => {
    mocks.getViewer.mockResolvedValue(member("individual", inDays(30)));
    mocks.sanityFetch.mockResolvedValue({ data: [OLD_MILL_ANSWER] });
    const directory = await listDirectory();
    expect(directory.contacts).toBe(false);
    expect(directory.visitor).toBe(false);
    expect(directory.entries).toHaveLength(1);
    expect(JSON.stringify(directory)).not.toContain("Sam Ortega");
    expect(mocks.sanityFetch).toHaveBeenCalledWith(
      expect.objectContaining({ params: { memberLevel: "individual" } }),
    );
  });

  it("follows a preview's perspective, for the member's own level only", async () => {
    mocks.getViewer.mockResolvedValue(member("sponsor", inDays(3)));
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "drafts", stega: true });
    mocks.sanityFetch.mockResolvedValue({ data: [] });
    await expect(listDirectory()).resolves.toEqual({
      contacts: true,
      visitor: false,
      entries: [],
    });
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: DIRECTORY_QUERY,
      params: { memberLevel: "sponsor" },
      perspective: "drafts",
      stega: true,
    });
  });

  it("reads nothing without a Sanity project", async () => {
    mocks.isConfigured = false;
    mocks.getViewer.mockResolvedValueOnce(member("band", inDays(30)));
    await expect(listDirectory()).resolves.toEqual({
      contacts: true,
      visitor: false,
      entries: [],
    });
    mocks.getViewer.mockResolvedValueOnce({ kind: "visitor" });
    await expect(listDirectory()).resolves.toEqual({
      contacts: false,
      visitor: true,
      entries: [],
    });
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });
});

describe("getVenueDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isConfigured = true;
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "published", stega: false });
  });

  it("asks Sanity for the venue's details only, at request time, the same for everyone", async () => {
    mocks.sanityFetch.mockResolvedValue({
      data: { capacity: "350", bookingContact: { name: "Sam Ortega" } },
    });
    await expect(getVenueDetails("venue-old-mill")).resolves.toEqual({ capacity: "350" });
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: VENUE_DETAILS_QUERY,
      params: { venue: "venue-old-mill" },
      perspective: "published",
      stega: false,
    });
    expect(mocks.connection).toHaveBeenCalledTimes(1);
    // Nobody's session is read: no level, so no contact, can come into it.
    expect(mocks.getViewer).not.toHaveBeenCalled();
  });

  it("follows a preview's perspective", async () => {
    mocks.getDynamicFetchOptions.mockResolvedValue({ perspective: "drafts", stega: true });
    mocks.sanityFetch.mockResolvedValue({ data: null });
    await expect(getVenueDetails("venue-old-mill")).resolves.toBeNull();
    expect(mocks.sanityFetch).toHaveBeenCalledWith(
      expect.objectContaining({ perspective: "drafts", stega: true }),
    );
  });

  it("reads nothing without a Sanity project", async () => {
    mocks.isConfigured = false;
    await expect(getVenueDetails("venue-old-mill")).resolves.toBeNull();
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });
});
