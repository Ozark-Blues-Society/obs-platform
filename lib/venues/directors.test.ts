// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkedVenue } from "@/sanity/content/venues";

const GRACE_ID = "00000000-0000-4000-8100-000000000027";
const NOW = new Date("2026-12-21T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

type DbError = { code: string; message: string } | null;
type Read = { table: string; columns: string; filters: Record<string, unknown> };

// A stand-in for Supabase, which answers as row level security would for the signed-in member:
// their profile, and their own links. Every read is recorded in `reads`.
const db = vi.hoisted(() => ({
  profile: null as object | null,
  profileError: null as DbError,
  links: [] as object[],
  linksError: null as DbError,
  reads: [] as Read[],
}));
// What Sanity says has become of each venue.
const sanity = vi.hoisted(() => ({
  venues: {} as Record<string, LinkedVenue>,
  lookUpVenues: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const read: Read = { table, columns: "", filters: {} };
      const answer = () => {
        db.reads.push(read);
        return table === "profiles"
          ? { data: db.profile, error: db.profileError }
          : { data: db.links, error: db.linksError };
      };
      const builder = {
        select: (columns: string) => {
          read.columns = columns;
          return builder;
        },
        eq: (column: string, value: unknown) => {
          read.filters = { ...read.filters, [column]: value };
          return builder;
        },
        maybeSingle: async () => answer(),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
      };
      return builder;
    },
  }),
}));
vi.mock("@/sanity/content/venues", () => ({ lookUpVenues: sanity.lookUpVenues }));

const { getDirectedVenueIds, getDirectedVenues, getPublishedVenues } = await import("./directors");

const RIVERSIDE: LinkedVenue = {
  id: "venue-riverside",
  status: "published",
  name: "The Riverside Tap",
  slug: "riverside-tap",
};
// Published, but no editor has given it a web address yet.
const ATTIC: LinkedVenue = {
  id: "venue-attic",
  status: "published",
  name: "Attic Room",
  slug: null,
};
const MILL: LinkedVenue = { id: "venue-mill", status: "unpublished", name: "Old Mill Music Hall" };
const GONE: LinkedVenue = { id: "venue-gone", status: "deleted", name: null };

const linksTo = (...venues: LinkedVenue[]) => venues.map((venue) => ({ venue_id: venue.id }));

beforeEach(() => {
  Object.assign(db, {
    profile: { level: "business", expires_at: at(30 * DAY) },
    profileError: null,
    links: linksTo(RIVERSIDE),
    linksError: null,
    reads: [],
  });
  sanity.venues = Object.fromEntries([RIVERSIDE, ATTIC, MILL, GONE].map((v) => [v.id, v]));
  sanity.lookUpVenues.mockReset();
  sanity.lookUpVenues.mockImplementation(
    async (ids: string[]) => new Map(ids.map((id) => [id, sanity.venues[id]])),
  );
});

describe("getDirectedVenues", () => {
  it("gives an active Business member the published venue they're linked to", async () => {
    expect(await getDirectedVenues(GRACE_ID, NOW)).toEqual([
      { id: "venue-riverside", name: "The Riverside Tap", slug: "riverside-tap" },
    ]);
    // Their own profile and links, which is all row level security lets a member read.
    expect(db.reads).toEqual(
      expect.arrayContaining([
        { table: "profiles", columns: "level, expires_at", filters: { id: GRACE_ID } },
        { table: "venue_directors", columns: "venue_id", filters: { profile_id: GRACE_ID } },
      ]),
    );
    expect(sanity.lookUpVenues).toHaveBeenCalledExactlyOnceWith(["venue-riverside"]);
  });

  it("gives an active Sponsor member each of their published venues, by name", async () => {
    db.profile = { level: "sponsor", expires_at: at(DAY) };
    db.links = linksTo(RIVERSIDE, ATTIC);

    expect(await getDirectedVenues(GRACE_ID, NOW)).toEqual([
      { id: "venue-attic", name: "Attic Room", slug: null },
      { id: "venue-riverside", name: "The Riverside Tap", slug: "riverside-tap" },
    ]);
  });

  it("leaves out a venue an editor has unpublished or deleted", async () => {
    db.links = linksTo(MILL, RIVERSIDE, GONE);

    expect(await getDirectedVenues(GRACE_ID, NOW)).toEqual([
      { id: "venue-riverside", name: "The Riverside Tap", slug: "riverside-tap" },
    ]);
  });

  it("gives nothing when every linked venue is unpublished", async () => {
    db.links = linksTo(MILL);

    expect(await getDirectedVenues(GRACE_ID, NOW)).toEqual([]);
  });

  it("gives nothing to a member no one has linked to a venue, without asking Sanity", async () => {
    db.links = [];

    expect(await getDirectedVenues(GRACE_ID, NOW)).toEqual([]);
    expect(sanity.lookUpVenues).not.toHaveBeenCalled();
  });

  it.each([
    ["whose membership has lapsed", { level: "business", expires_at: at(-DAY) }],
    ["whose membership ends this instant", { level: "sponsor", expires_at: at(0) }],
    ["at the Band level", { level: "band", expires_at: at(30 * DAY) }],
    ["at the Individual level", { level: "individual", expires_at: at(30 * DAY) }],
    ["who never paid", { level: null, expires_at: null }],
    ["with a level the website doesn't know", { level: "patron", expires_at: at(30 * DAY) }],
    ["without a profile", null],
  ])("gives nothing to a linked member %s, without asking Sanity", async (_case, profile) => {
    db.profile = profile;

    expect(await getDirectedVenues(GRACE_ID, NOW)).toEqual([]);
    expect(sanity.lookUpVenues).not.toHaveBeenCalled();
  });

  it("goes by the time it's given", async () => {
    db.profile = { level: "business", expires_at: "2026-12-31T06:00:00.000Z" };

    expect(await getDirectedVenues(GRACE_ID, new Date("2026-12-31T05:59:59.999Z"))).toHaveLength(1);
    expect(await getDirectedVenues(GRACE_ID, new Date("2026-12-31T06:00:00.000Z"))).toEqual([]);
  });

  it("throws when Supabase can't be read, rather than saying the member directs nothing", async () => {
    db.linksError = { code: "57014", message: "canceling statement due to statement timeout" };
    await expect(getDirectedVenues(GRACE_ID, NOW)).rejects.toThrow(
      "Reading the member's venue links failed: 57014",
    );

    db.linksError = null;
    db.profileError = { code: "08006", message: "connection failure" };
    await expect(getDirectedVenues(GRACE_ID, NOW)).rejects.toThrow(
      "Reading the member's profile failed: 08006",
    );
  });

  it("passes on Sanity's failure", async () => {
    sanity.lookUpVenues.mockRejectedValue(new Error("timeout"));

    await expect(getDirectedVenues(GRACE_ID, NOW)).rejects.toThrow("timeout");
  });
});

describe("getDirectedVenueIds and getPublishedVenues", () => {
  it("say who directs a venue without Sanity, then which of the venues are published", async () => {
    db.links = linksTo(MILL, RIVERSIDE);
    sanity.lookUpVenues.mockRejectedValue(new Error("timeout"));

    // My Account can tell a director apart from everyone else even while Sanity is down.
    expect(await getDirectedVenueIds(GRACE_ID, NOW)).toEqual(["venue-mill", "venue-riverside"]);
    await expect(getPublishedVenues(["venue-riverside"])).rejects.toThrow("timeout");
  });

  it("give nothing for a membership that has ended", async () => {
    db.profile = { level: "business", expires_at: at(-DAY) };

    expect(await getDirectedVenueIds(GRACE_ID, NOW)).toEqual([]);
    expect(sanity.lookUpVenues).not.toHaveBeenCalled();
  });
});
