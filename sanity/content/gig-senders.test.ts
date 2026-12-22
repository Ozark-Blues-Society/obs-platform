// @vitest-environment node
// Taking a deleted member's name off the gigs they sent, with a stand-in for next-sanity's client.
// The query runs with groq-js, Sanity's own query engine; e2e/daily-jobs.spec.ts runs the store
// against the end-to-end tests' stand-in for Sanity's API.
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What the client was made with, what it was asked, and the transactions it committed.
const sanity = vi.hoisted(() => ({
  configs: [] as Record<string, unknown>[],
  answers: [] as unknown[],
  queries: [] as unknown[][],
  commits: [] as { id: string; patch: Record<string, unknown> }[][],
  commitError: null as Error | null,
}));

vi.mock("next-sanity", () => ({
  createClient: (config: Record<string, unknown>) => {
    sanity.configs.push(config);
    return {
      fetch: async (query: string, params: unknown) => {
        sanity.queries.push([query, params]);
        return sanity.answers.shift();
      },
      transaction: () => {
        const patches: { id: string; patch: Record<string, unknown> }[] = [];
        const transaction = {
          patch: (id: string, build: (patch: unknown) => unknown) => {
            // A builder that records the operations, as the client's Patch does.
            const ops: Record<string, unknown> = {};
            const patch = {
              unset: (paths: string[]) => {
                ops.unset = paths;
                return patch;
              },
              set: (fields: Record<string, unknown>) => {
                ops.set = fields;
                return patch;
              },
            };
            build(patch);
            patches.push({ id, patch: ops });
            return transaction;
          },
          commit: async () => {
            if (sanity.commitError) throw sanity.commitError;
            sanity.commits.push(patches);
            return { transactionId: "t1", results: [] };
          },
        };
        return transaction;
      },
    };
  },
}));

const { createGigSenderStore, GIG_SENDERS_TIMEOUT_MS, SENDER_GIGS_QUERY } =
  await import("./gig-senders");

const ADA = "00000000-0000-4000-8100-000000000021";
const BO = "00000000-0000-4000-8100-000000000022";
const CONFIG = { projectId: "abc123xy", dataset: "development", token: "skWrite" };

beforeEach(() => {
  Object.assign(sanity, { configs: [], answers: [], queries: [], commits: [], commitError: null });
});

describe("SENDER_GIGS_QUERY", () => {
  it("finds every copy of every event the account sent, and nothing else", async () => {
    const sentBy = (profileId: string, more: Record<string, unknown> = {}) => ({
      submittedBy: { profileId, name: "Ada Lovelace", ...more },
    });
    const dataset = [
      { _id: "gig-1", _type: "event", ...sentBy(ADA) },
      { _id: "drafts.gig-1", _type: "event", ...sentBy(ADA) },
      { _id: "versions.rSpring.gig-1", _type: "event", ...sentBy(ADA) },
      {
        _id: "drafts.gig-2",
        _type: "event",
        ...sentBy(ADA, { directorOf: { _type: "reference", _ref: "venue-1", _weak: true } }),
      },
      // Another member's, one an editor made, and another type of document.
      { _id: "drafts.gig-3", _type: "event", ...sentBy(BO) },
      { _id: "event-4", _type: "event", title: "Blues in the Park" },
      { _id: "venue-1", _type: "venue", ...sentBy(ADA) },
    ];

    const result = await (
      await evaluate(parse(SENDER_GIGS_QUERY), { dataset, params: { profileId: ADA } })
    ).get();

    expect(result).toEqual(["gig-1", "drafts.gig-1", "versions.rSpring.gig-1", "drafts.gig-2"]);
  });
});

describe("createGigSenderStore", () => {
  it("reads every copy (the raw perspective) with the write token, skipping the CDN, and tries once", () => {
    createGigSenderStore(CONFIG);

    expect(sanity.configs).toEqual([
      {
        projectId: "abc123xy",
        dataset: "development",
        apiVersion: "2026-11-26",
        useCdn: false,
        perspective: "raw",
        token: "skWrite",
        timeout: GIG_SENDERS_TIMEOUT_MS,
        maxRetries: 0,
      },
    ]);
    expect(GIG_SENDERS_TIMEOUT_MS).toBe(3_000);
  });

  it("talks to the end-to-end tests' stand-in when given one", () => {
    createGigSenderStore({ ...CONFIG, apiHost: "http://127.0.0.1:3400" });

    expect(sanity.configs[0]).toMatchObject({
      apiHost: "http://127.0.0.1:3400",
      useProjectHostname: false,
    });
  });

  it("takes Submitted by off every copy in one transaction, checks, and counts them", async () => {
    const store = createGigSenderStore(CONFIG);
    sanity.answers = [["gig-1", "drafts.gig-1", "versions.rSpring.gig-1"], []];

    expect(await store.remove(ADA)).toBe(3);
    expect(sanity.queries).toEqual([
      [SENDER_GIGS_QUERY, { profileId: ADA }],
      [SENDER_GIGS_QUERY, { profileId: ADA }],
    ]);
    expect(sanity.commits).toEqual([
      [
        { id: "gig-1", patch: { unset: ["submittedBy"] } },
        { id: "drafts.gig-1", patch: { unset: ["submittedBy"] } },
        { id: "versions.rSpring.gig-1", patch: { unset: ["submittedBy"] } },
      ],
    ]);
  });

  it("changes nothing for a member who sent no gigs", async () => {
    const store = createGigSenderStore(CONFIG);
    sanity.answers = [[]];

    expect(await store.remove(BO)).toBe(0);
    expect(sanity.queries).toHaveLength(1);
    expect(sanity.commits).toEqual([]);
  });

  it("throws when Sanity refuses the transaction, as for a version in a scheduled release", async () => {
    const store = createGigSenderStore(CONFIG);
    sanity.answers = [["versions.rScheduled.gig-1"]];
    sanity.commitError = new Error("Document is in a locked release");

    await expect(store.remove(ADA)).rejects.toThrow("Document is in a locked release");
  });

  it("throws when an event still names them afterwards, so the note stays for the next run", async () => {
    const store = createGigSenderStore(CONFIG);
    // An editor made a draft of the published event in between.
    sanity.answers = [["gig-1"], ["drafts.gig-1"]];

    await expect(store.remove(ADA)).rejects.toThrow(
      "an event they sent changed meanwhile and still names them",
    );
  });

  it("refuses an answer that isn't a list of document IDs", async () => {
    for (const answer of [null, [{ _id: "gig-1" }], "gig-1"]) {
      const store = createGigSenderStore(CONFIG);
      sanity.answers = [answer];
      await expect(store.remove(ADA)).rejects.toThrow(
        "Sanity answered with something other than document IDs",
      );
    }
    expect(sanity.commits).toEqual([]);
  });
});
