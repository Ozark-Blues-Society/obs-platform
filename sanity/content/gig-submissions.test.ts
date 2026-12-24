// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GigEventDraft, GigVenueDraft } from "@/lib/gigs/gig-documents";

// A stand-in for next-sanity's client that records how it was made and what it was asked.
const sanity = vi.hoisted(() => ({
  configs: [] as Record<string, unknown>[],
  calls: [] as unknown[][],
  rows: [] as unknown,
}));

vi.mock("next-sanity", () => ({
  createClient: (config: Record<string, unknown>) => {
    sanity.configs.push(config);
    return {
      fetch: async (query: string, params?: unknown, options?: unknown) => {
        sanity.calls.push(
          options === undefined ? ["fetch", query, params] : ["fetch", query, params, options],
        );
        return sanity.rows;
      },
      assets: {
        upload: async (type: string, body: unknown, options: unknown) => {
          sanity.calls.push(["upload", type, body, options]);
          return { _id: "image-0a1b2c3d-1x1-png" };
        },
      },
      transaction: () => {
        const steps: unknown[][] = [];
        const transaction = {
          create: (doc: { _id: string }) => {
            steps.push(["create", doc._id]);
            return transaction;
          },
          commit: async () => {
            sanity.calls.push(["commit", steps]);
            return { transactionId: "t1", results: [] };
          },
        };
        return transaction;
      },
    };
  },
}));

type Env = { SANITY_API_WRITE_TOKEN?: string; SANITY_API_HOST_STAND_IN?: string };

/** The module, loaded afresh with these server variables and a real or placeholder project. */
async function load(env: Env, configured = true) {
  vi.resetModules();
  vi.doMock("@/lib/env/server", () => ({ serverEnv: () => env }));
  vi.doMock("../env", () => ({
    apiVersion: "2026-11-26",
    dataset: "development",
    projectId: configured ? "abc123xy" : "placeholder",
    isConfigured: configured,
  }));
  return import("./gig-submissions");
}

const EVENT = { _id: "drafts.gig-event", _type: "event" } as GigEventDraft;
const VENUE = { _id: "drafts.gig-venue", _type: "venue" } as GigVenueDraft;

beforeEach(() => {
  Object.assign(sanity, { configs: [], calls: [], rows: [] });
});

describe("gigSubmissionsOpen", () => {
  it("is on once the project exists and the website has a write token", async () => {
    expect((await load({ SANITY_API_WRITE_TOKEN: "skWrite" })).gigSubmissionsOpen).toBe(true);
    expect((await load({})).gigSubmissionsOpen).toBe(false);
    expect((await load({ SANITY_API_WRITE_TOKEN: "skWrite" }, false)).gigSubmissionsOpen).toBe(
      false,
    );
  });
});

describe("gigSenderStore", () => {
  it("is there once gig submissions are on, writing with the token", async () => {
    expect((await load({})).gigSenderStore()).toBeUndefined();
    expect((await load({ SANITY_API_WRITE_TOKEN: "skWrite" }, false)).gigSenderStore()).toBe(
      undefined,
    );
    expect(sanity.configs).toEqual([]);

    expect((await load({ SANITY_API_WRITE_TOKEN: "skWrite" })).gigSenderStore()).toBeDefined();
    expect(sanity.configs).toEqual([
      expect.objectContaining({
        projectId: "abc123xy",
        dataset: "development",
        perspective: "raw",
        token: "skWrite",
      }),
    ]);
    expect(sanity.configs[0]).not.toHaveProperty("apiHost");
  });

  it("talks to the end-to-end tests' stand-in when one is set", async () => {
    const gigs = await load({
      SANITY_API_WRITE_TOKEN: "e2e-write",
      SANITY_API_HOST_STAND_IN: "http://127.0.0.1:3400",
    });
    gigs.gigSenderStore();
    expect(sanity.configs[0]).toMatchObject({
      apiHost: "http://127.0.0.1:3400",
      useProjectHostname: false,
      token: "e2e-write",
    });
  });
});

describe("the write client", () => {
  it("writes with the token, reads published content only, and skips the CDN", async () => {
    const gigs = await load({ SANITY_API_WRITE_TOKEN: "skWrite" });
    await gigs.listVenueChoices();
    await gigs.findVenue("venue-old-mill");
    expect(sanity.configs).toEqual([
      {
        projectId: "abc123xy",
        dataset: "development",
        apiVersion: "2026-11-26",
        useCdn: false,
        perspective: "published",
        token: "skWrite",
      },
    ]);
  });

  it("talks to the end-to-end tests' stand-in when one is set", async () => {
    const gigs = await load({
      SANITY_API_WRITE_TOKEN: "e2e-write",
      SANITY_API_HOST_STAND_IN: "http://127.0.0.1:3400",
    });
    await gigs.listVenueChoices();
    expect(sanity.configs[0]).toMatchObject({
      apiHost: "http://127.0.0.1:3400",
      useProjectHostname: false,
      token: "e2e-write",
    });
  });

  it("refuses to run without a token", async () => {
    const gigs = await load({});
    await expect(gigs.listVenueChoices()).rejects.toThrow("SANITY_API_WRITE_TOKEN isn't set");
    expect(sanity.configs).toEqual([]);
  });
});

describe("listVenueChoices and findVenue", () => {
  it("list the venues by name, skipping any without an ID or a name", async () => {
    const gigs = await load({ SANITY_API_WRITE_TOKEN: "skWrite" });
    sanity.rows = [
      { _id: "venue-blue-room", name: " Blue Room " },
      { _id: "venue-no-name", name: "  " },
      { name: "No ID" },
      null,
      "nonsense",
    ];
    expect(await gigs.listVenueChoices()).toEqual([{ id: "venue-blue-room", name: "Blue Room" }]);
    expect(sanity.calls[0]).toEqual(["fetch", gigs.VENUE_CHOICES_QUERY, undefined]);

    sanity.rows = { _id: "venue-blue-room", name: "Blue Room" };
    expect(await gigs.findVenue("venue-blue-room")).toEqual({
      id: "venue-blue-room",
      name: "Blue Room",
    });
    expect(sanity.calls[1]).toEqual(["fetch", gigs.VENUE_BY_ID_QUERY, { id: "venue-blue-room" }]);
    sanity.rows = null;
    expect(await gigs.findVenue("venue-gone")).toBeNull();
  });

  it("ask for published venues only, even if the perspective lets drafts through", async () => {
    const { VENUE_BY_ID_QUERY, VENUE_CHOICES_QUERY } = await load({});
    const dataset = [
      { _id: "venue-old-mill", _type: "venue", name: "Old Mill Music Hall" },
      { _id: "venue-blue-room", _type: "venue", name: "blue room" },
      { _id: "drafts.venue-old-mill", _type: "venue", name: "Old Mill (edited)" },
      { _id: "drafts.member-venue", _type: "venue", name: "A member's new venue" },
      { _id: "versions.r1.venue-x", _type: "venue", name: "In a release" },
      { _id: "venue-unnamed", _type: "venue" },
      { _id: "event-1", _type: "event", name: "Not a venue" },
    ];
    const run = async (query: string, params: Record<string, unknown> = {}) =>
      (await evaluate(parse(query), { dataset, params })).get();

    expect(await run(VENUE_CHOICES_QUERY)).toEqual([
      { _id: "venue-blue-room", name: "blue room" },
      { _id: "venue-old-mill", name: "Old Mill Music Hall" },
    ]);
    expect(await run(VENUE_BY_ID_QUERY, { id: "venue-old-mill" })).toEqual({
      _id: "venue-old-mill",
      name: "Old Mill Music Hall",
    });
    for (const id of ["drafts.member-venue", "versions.r1.venue-x", "venue-unnamed", "event-1"]) {
      expect(await run(VENUE_BY_ID_QUERY, { id }), id).toBeNull();
    }
  });
});

describe("listMemberGigs", () => {
  const ME = "00000000-0000-4000-8100-000000000019";
  const OTHER = "00000000-0000-4000-8100-000000000018";

  it("asks for the member's events, drafts included, and says where each gig stands", async () => {
    const gigs = await load({ SANITY_API_WRITE_TOKEN: "skWrite" });
    sanity.rows = [
      {
        _id: "drafts.g1",
        title: "Waiting",
        start: "2026-12-05T02:00:00.000Z",
        submissionStatus: "pending",
        slug: "waiting-2026-12-04",
      },
      {
        _id: "g2",
        title: "On the calendar",
        start: "2026-12-12T02:00:00.000Z",
        submissionStatus: "pending",
        slug: "on-the-calendar-2026-12-11",
        directorOf: "venue-riverside",
      },
    ];
    expect(await gigs.listMemberGigs(ME)).toEqual([
      {
        id: "g1",
        title: "Waiting",
        start: "2026-12-05T02:00:00.000Z",
        status: "pending",
        path: null,
        directorOf: null,
      },
      {
        id: "g2",
        title: "On the calendar",
        start: "2026-12-12T02:00:00.000Z",
        status: "published",
        path: "/events/on-the-calendar-2026-12-11",
        directorOf: "venue-riverside",
      },
    ]);
    // Drafts and published documents side by side: the client's own perspective is "published".
    expect(sanity.calls).toEqual([
      ["fetch", gigs.MEMBER_GIGS_QUERY, { profileId: ME }, { perspective: "raw" }],
    ]);
  });

  it("finds the member's own events only: drafts and published copies, not a release's", async () => {
    const { MEMBER_GIGS_QUERY } = await load({});
    const mine = { profileId: ME, name: "Sam Rivers" };
    const dataset = [
      {
        _id: "drafts.g1",
        _type: "event",
        submittedBy: mine,
        submissionStatus: "pending",
        title: "Mine, waiting",
        slug: { _type: "slug", current: "mine-waiting" },
        start: "2026-12-05T02:00:00.000Z",
        body: [{ _type: "block", _key: "p0" }],
      },
      {
        _id: "g2",
        _type: "event",
        // Sent as a venue's director.
        submittedBy: {
          ...mine,
          directorOf: { _type: "reference", _ref: "venue-riverside", _weak: true },
        },
        title: "Mine, published",
      },
      { _id: "drafts.g2", _type: "event", submittedBy: mine, title: "Mine, edited" },
      { _id: "versions.r1.g3", _type: "event", submittedBy: mine, title: "In a release" },
      { _id: "drafts.theirs", _type: "event", submittedBy: { profileId: OTHER }, title: "Theirs" },
      { _id: "society-event", _type: "event", title: "The Society's own" },
      { _id: "drafts.venue", _type: "venue", submittedBy: mine, name: "Not an event" },
    ];
    const rows = (await (
      await evaluate(parse(MEMBER_GIGS_QUERY), { dataset, params: { profileId: ME } })
    ).get()) as { _id: string; directorOf: string | null }[];
    expect(rows.map((each) => each._id).sort()).toEqual(["drafts.g1", "drafts.g2", "g2"]);
    // Only what My Account shows: not the description, nor who sent it.
    expect(rows.find((each) => each._id === "drafts.g1")).toEqual({
      _id: "drafts.g1",
      title: "Mine, waiting",
      start: "2026-12-05T02:00:00.000Z",
      submissionStatus: "pending",
      slug: "mine-waiting",
      directorOf: null,
    });
    // The venue's ID, though the venue itself isn't there: nothing follows the reference.
    expect(rows.find((each) => each._id === "g2")?.directorOf).toBe("venue-riverside");
  });
});

describe("uploadGigPhoto", () => {
  it("uploads the bytes as an image under a plain name, and gives back the asset's ID", async () => {
    const gigs = await load({ SANITY_API_WRITE_TOKEN: "skWrite" });
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    expect(await gigs.uploadGigPhoto(bytes, "image/png")).toBe("image-0a1b2c3d-1x1-png");
    expect(sanity.calls).toEqual([
      [
        "upload",
        "image",
        Buffer.from(bytes),
        { filename: "gig-photo.png", contentType: "image/png" },
      ],
    ]);
  });
});

describe("saveGigDrafts", () => {
  it("creates the venue, then the event, in one transaction", async () => {
    const gigs = await load({ SANITY_API_WRITE_TOKEN: "skWrite" });
    await gigs.saveGigDrafts({ event: EVENT, venue: VENUE });
    await gigs.saveGigDrafts({ event: EVENT, venue: null });
    expect(sanity.calls).toEqual([
      [
        "commit",
        [
          ["create", "drafts.gig-venue"],
          ["create", "drafts.gig-event"],
        ],
      ],
      ["commit", [["create", "drafts.gig-event"]]],
    ]);
  });

  it("never writes a published document", async () => {
    const gigs = await load({ SANITY_API_WRITE_TOKEN: "skWrite" });
    const published = { ...EVENT, _id: "gig-event" };
    await expect(gigs.saveGigDrafts({ event: published, venue: null })).rejects.toThrow(
      "drafts only",
    );
    await expect(
      gigs.saveGigDrafts({ event: EVENT, venue: { ...VENUE, _id: "gig-venue" } }),
    ).rejects.toThrow("drafts only");
    expect(sanity.calls).toEqual([]);
  });
});
