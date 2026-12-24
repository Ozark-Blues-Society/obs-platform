// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ isConfigured: true, fetch: vi.fn() }));
// next-sanity/live only runs in React Server Components (see sanity/live.test.ts).
vi.mock("../live", () => ({ client: { fetch: mocks.fetch } }));
vi.mock("../env", () => ({
  get isConfigured() {
    return mocks.isConfigured;
  },
}));

const {
  PUBLISHED_VENUES_QUERY,
  VENUES_BY_ID_QUERY,
  VENUES_TIMEOUT_MS,
  listPublishedVenues,
  lookUpVenues,
} = await import("./venues");

const venue = (id: string, name?: string, slug?: string) => ({
  _id: id,
  _type: "venue",
  name,
  ...(slug !== undefined && { slug: { _type: "slug", current: slug } }),
});

// A Riverside Tap that's published (with an editor's unsaved changes in a draft), an Old Mill an
// editor has unpublished (only the draft is left), a venue in a release, an event, and a venue
// without a name. Only the Riverside Tap and the Old Mill have a web address.
const DATASET = [
  venue("venue-riverside", "The Riverside Tap", "riverside-tap"),
  venue("drafts.venue-riverside", "The Riverside Tap (new name)", "riverside-tap-new"),
  venue("drafts.venue-mill", "Old Mill Music Hall", "old-mill"),
  venue("versions.r1.venue-release", "Release Hall"),
  { _id: "event-1", _type: "event", name: "Not a venue" },
  venue("venue-nameless"),
  venue("venue-attic", "attic Room"),
];

async function run(query: string, params: Record<string, unknown> = {}) {
  return (await evaluate(parse(query), { dataset: DATASET, params })).get();
}

beforeEach(() => {
  mocks.isConfigured = true;
  mocks.fetch.mockReset();
});

describe("PUBLISHED_VENUES_QUERY", () => {
  it("lists the published venues with a name, by name whatever the case", async () => {
    expect(await run(PUBLISHED_VENUES_QUERY)).toEqual([
      { _id: "venue-attic", name: "attic Room" },
      { _id: "venue-riverside", name: "The Riverside Tap" },
    ]);
  });
});

describe("VENUES_BY_ID_QUERY", () => {
  it("finds the published venues and the drafts asked for, and nothing else", async () => {
    const rows = await run(VENUES_BY_ID_QUERY, {
      ids: ["venue-riverside", "venue-mill", "venue-gone"],
      draftIds: ["drafts.venue-riverside", "drafts.venue-mill", "drafts.venue-gone"],
    });
    expect(rows).toEqual(
      expect.arrayContaining([
        { _id: "venue-riverside", name: "The Riverside Tap", slug: "riverside-tap" },
        {
          _id: "drafts.venue-riverside",
          name: "The Riverside Tap (new name)",
          slug: "riverside-tap-new",
        },
        { _id: "drafts.venue-mill", name: "Old Mill Music Hall", slug: "old-mill" },
      ]),
    );
    expect(rows).toHaveLength(3);
  });
});

describe("listPublishedVenues", () => {
  it("asks Sanity's API, not its cached CDN, for the published venues, and gives up after a few seconds", async () => {
    mocks.fetch.mockResolvedValue([
      { _id: "venue-attic", name: " attic Room " },
      { _id: "venue-riverside", name: "The Riverside Tap" },
      { _id: "venue-blank", name: " " },
      { name: "No id" },
      null,
    ]);

    expect(await listPublishedVenues()).toEqual([
      { id: "venue-attic", name: "attic Room" },
      { id: "venue-riverside", name: "The Riverside Tap" },
    ]);
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      PUBLISHED_VENUES_QUERY,
      {},
      { perspective: "published", stega: false, useCdn: false, timeout: VENUES_TIMEOUT_MS },
    );
  });

  it("lists none, without asking, until Sanity is set up", async () => {
    mocks.isConfigured = false;

    expect(await listPublishedVenues()).toEqual([]);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("passes on Sanity's failure", async () => {
    mocks.fetch.mockRejectedValue(new Error("timeout"));

    await expect(listPublishedVenues()).rejects.toThrow("timeout");
  });
});

describe("lookUpVenues", () => {
  it("tells published, unpublished and deleted venues apart, from one raw read of the API", async () => {
    mocks.fetch.mockImplementation((query: string, params: Record<string, unknown>) =>
      run(query, params),
    );

    const venues = await lookUpVenues([
      "venue-riverside",
      "venue-mill",
      "venue-gone",
      "venue-mill",
    ]);

    expect([...venues.values()]).toEqual([
      // The published name and web address, not the draft's.
      {
        id: "venue-riverside",
        status: "published",
        name: "The Riverside Tap",
        slug: "riverside-tap",
      },
      // No page while it's unpublished, so no web address.
      { id: "venue-mill", status: "unpublished", name: "Old Mill Music Hall" },
      { id: "venue-gone", status: "deleted", name: null },
    ]);
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      VENUES_BY_ID_QUERY,
      {
        ids: ["venue-riverside", "venue-mill", "venue-gone"],
        draftIds: ["drafts.venue-riverside", "drafts.venue-mill", "drafts.venue-gone"],
      },
      { perspective: "raw", stega: false, useCdn: false, timeout: VENUES_TIMEOUT_MS },
    );
  });

  it("gives a published venue without a web address none", async () => {
    mocks.fetch.mockImplementation((query: string, params: Record<string, unknown>) =>
      run(query, params),
    );

    expect((await lookUpVenues(["venue-attic"])).get("venue-attic")).toEqual({
      id: "venue-attic",
      status: "published",
      name: "attic Room",
      slug: null,
    });

    mocks.fetch.mockResolvedValue([{ _id: "venue-attic", name: "attic Room", slug: "  " }]);
    expect((await lookUpVenues(["venue-attic"])).get("venue-attic")).toMatchObject({ slug: null });
  });

  it("asks nothing for no venues", async () => {
    expect((await lookUpVenues([])).size).toBe(0);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("finds every venue deleted, without asking, until Sanity is set up", async () => {
    mocks.isConfigured = false;

    expect([...(await lookUpVenues(["venue-riverside"])).values()]).toEqual([
      { id: "venue-riverside", status: "deleted", name: null },
    ]);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("passes on Sanity's failure", async () => {
    mocks.fetch.mockRejectedValue(new Error("timeout"));

    await expect(lookUpVenues(["venue-riverside"])).rejects.toThrow("timeout");
  });
});
