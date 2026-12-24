// @vitest-environment node
// The route with the real Zeffy client (lib/zeffy/client.ts) and list (lib/zeffy/ticket-sales.ts),
// answered by a stand-in for Zeffy's API built from the spec snapshot's fixtures: nothing here
// reaches Zeffy, and the key is a made-up one.
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/auth/roles";
import {
  donationCampaign,
  listedCampaign,
  membershipCampaign,
  membershipV2Campaign,
  ticketingCampaign,
  zeffyErrors,
  zeffyList,
} from "@/lib/zeffy/fixtures";
import { syntheticZeffyId } from "@/lib/zeffy/level-mapping";
import type { ZeffyCampaign } from "@/lib/zeffy/schemas";
import type { TicketSalesPage } from "@/lib/zeffy/ticket-sale-link";

const KEY = "zeffy-made-up-key-for-route-tests";
const EDITOR = { id: "00000000-0000-4000-8100-000000000016", email: "editor@example.com" };

// Who is asking, and this environment's settings.
const site = vi.hoisted(() => ({
  configured: true,
  user: null as { id: string; email: string | null } | null,
  roles: [] as Role[],
  zeffyKey: undefined as string | undefined,
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/config", () => ({
  readSupabaseConfig: () => (site.configured ? { url: "http://x", publishableKey: "k" } : null),
}));
vi.mock("@/lib/auth/user", () => ({
  getCurrentUser: async () => {
    // As the real one does: without Supabase's settings it can't check anyone's session.
    if (!site.configured) throw new Error("Supabase isn't configured");
    return site.user;
  },
  getRoles: async () => site.roles,
}));
vi.mock("@/lib/env/server", () => ({ serverEnv: () => ({ ZEFFY_API_KEY: site.zeffyKey }) }));

// The stand-in for Zeffy: answers in order, and every request it got.
type Answer = { status: number; body: unknown; headers?: Record<string, string> } | Error;
const zeffy = {
  answers: [] as Answer[],
  requests: [] as { url: string; authorization: string | null }[],
};
// Everything the route answered, headers included, to check the key is in none of it.
const answered: string[] = [];

function standIn(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  zeffy.requests.push({ url, authorization: new Headers(init?.headers).get("authorization") });
  const next = zeffy.answers.shift();
  if (!next) return Promise.reject(new Error(`The test queued no answer for ${url}`));
  if (next instanceof Error) return Promise.reject(next);
  return Promise.resolve(
    new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { "content-type": "application/json", ...next.headers },
    }),
  );
}

beforeEach(() => {
  // A fresh route, list and client for each test: the list keeps Zeffy's answer for a minute.
  vi.resetModules();
  Object.assign(site, { configured: true, user: EDITOR, roles: ["editor"], zeffyKey: KEY });
  zeffy.answers = [];
  zeffy.requests = [];
  answered.length = 0;
  vi.stubGlobal("fetch", vi.fn(standIn));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(zeffy.answers, "answers the test queued but Zeffy wasn't asked for").toEqual([]);
  for (const text of answered) expect(text).not.toContain(KEY);
  // The key goes to Zeffy's API, and nowhere else.
  for (const request of zeffy.requests) {
    expect(request.url.startsWith("https://api.zeffy.com/api/v1/campaigns?")).toBe(true);
    expect(request.authorization).toBe(`Bearer ${KEY}`);
  }
});

async function get(query = "") {
  const { GET } = await import("./route");
  const response = await GET(new Request(`http://localhost/api/zeffy/campaigns${query}`));
  const text = await response.text();
  answered.push(text, JSON.stringify([...response.headers]));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return { status: response.status, body: JSON.parse(text) as unknown, headers: response.headers };
}

/** A ticket sale of the test's own: the n-th, created n minutes after the fixture's. */
function show(n: number): ZeffyCampaign {
  return {
    ...listedCampaign(ticketingCampaign),
    id: syntheticZeffyId("campaign", 100 + n),
    title: `Show ${n}`,
    url: `https://example.com/zeffy/show-${n}`,
    created: ticketingCampaign.created + n * 60,
  };
}

const page = (data: ZeffyCampaign[], nextCursor: string | null = null): Answer => ({
  status: 200,
  body: zeffyList(data, nextCursor),
});

describe("who can have the list", () => {
  it("asks a visitor to sign in to the website, without asking Zeffy", async () => {
    site.user = null;
    expect(await get()).toMatchObject({ status: 401, body: { problem: "sign-in" } });
    // Without Supabase nobody can sign in.
    site.user = EDITOR;
    site.configured = false;
    expect(await get()).toMatchObject({ status: 401, body: { problem: "sign-in" } });
    expect(zeffy.requests).toEqual([]);
  });

  it.each([[[]], [["moderator"]], [["membership_manager"]]] as [Role[]][])(
    "turns away a member with the roles %j, without asking Zeffy",
    async (roles) => {
      site.roles = roles;
      expect(await get()).toMatchObject({ status: 403, body: { problem: "not-editor" } });
      expect(zeffy.requests).toEqual([]);
    },
  );

  it.each([[["editor"]], [["admin"]]] as [Role[]][])(
    "gives the list to a member with the roles %j",
    async (roles) => {
      site.roles = roles;
      zeffy.answers.push(page([listedCampaign(ticketingCampaign)]));
      expect(await get()).toMatchObject({ status: 200, body: { total: 1 } });
    },
  );
});

describe("the list", () => {
  it("holds each ticket sale's id, title, public page and dates, and nothing else", async () => {
    // The membership form, with the category Zeffy gives the real one, isn't a ticket sale.
    zeffy.answers.push(
      page([listedCampaign(membershipV2Campaign), listedCampaign(ticketingCampaign)]),
    );
    const { body } = await get();
    expect(body).toEqual({
      sales: [
        {
          id: ticketingCampaign.id,
          title: ticketingCampaign.title,
          url: ticketingCampaign.url,
          dates: ticketingCampaign.occurrences.map((occurrence) =>
            new Date(occurrence.start * 1000).toISOString(),
          ),
        },
      ],
      page: 1,
      pageCount: 1,
      total: 1,
    } satisfies TicketSalesPage);
  });

  it("follows Zeffy's pages, leaves out other campaigns, and pages the list itself", async () => {
    const shows = Array.from({ length: 13 }, (_, i) => show(i + 1));
    zeffy.answers.push(
      page([...shows.slice(0, 7), listedCampaign(membershipCampaign)], "cursor-1"),
      page([listedCampaign(donationCampaign), ...shows.slice(7)]),
    );
    const titles = (body: unknown) => (body as TicketSalesPage).sales.map((sale) => sale.title);

    const first = await get();
    expect(first.body).toMatchObject({ page: 1, pageCount: 2, total: 13 });
    // The newest campaign first.
    expect(titles(first.body)).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4].map((n) => `Show ${n}`));
    const second = await get("?page=2");
    expect(second.body).toMatchObject({ page: 2, pageCount: 2, total: 13 });
    expect(titles(second.body)).toEqual(["Show 3", "Show 2", "Show 1"]);
    // A page past the end, as after a ticket sale was archived: the last page.
    expect((await get("?page=9")).body).toMatchObject({ page: 2, pageCount: 2 });

    // Two pages from Zeffy, 100 campaigns a page, once for all three requests.
    expect(zeffy.requests.map((request) => new URL(request.url).search)).toEqual([
      "?limit=100",
      "?limit=100&starting_after=cursor-1",
    ]);
  });

  it("has one empty page when there are no ticket sales", async () => {
    zeffy.answers.push(page([listedCampaign(donationCampaign)]));
    expect((await get()).body).toEqual({ sales: [], page: 1, pageCount: 1, total: 0 });
  });

  it.each(["0", "-1", "1.5", "abc", "10000", ""])(
    "refuses the page %j, without asking Zeffy",
    async (pageNumber) => {
      expect(await get(`?page=${pageNumber}`)).toMatchObject({
        status: 400,
        body: { problem: "bad-request" },
      });
      expect(zeffy.requests).toEqual([]);
    },
  );

  it("asks Zeffy again after a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    zeffy.answers.push(page([show(1)]), page([show(1), show(2)]));
    expect((await get()).body).toMatchObject({ total: 1 });
    vi.advanceTimersByTime(59_000);
    expect((await get()).body).toMatchObject({ total: 1 });
    vi.advanceTimersByTime(1_000);
    expect((await get()).body).toMatchObject({ total: 2 });
    expect(zeffy.requests).toHaveLength(2);
  });
});

describe("when Zeffy can't give the list", () => {
  it("says Zeffy isn't connected without ZEFFY_API_KEY", async () => {
    site.zeffyKey = undefined;
    expect(await get()).toMatchObject({ status: 503, body: { problem: "not-connected" } });
    expect(zeffy.requests).toEqual([]);
  });

  it("waits out a one-second 429", async () => {
    vi.useFakeTimers();
    zeffy.answers.push(
      { status: 429, body: zeffyErrors.rateLimitExceeded, headers: { "retry-after": "1" } },
      page([show(1)]),
    );
    const answer = get();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await answer).toMatchObject({ status: 200, body: { total: 1 } });
    expect(zeffy.requests).toHaveLength(2);
  });

  it("says Zeffy is busy after a longer 429, with Retry-After, and asks nothing until then", async () => {
    zeffy.answers.push({
      status: 429,
      body: zeffyErrors.rateLimitExceeded,
      headers: { "retry-after": "60" },
    });
    const busy = await get();
    expect(busy).toMatchObject({ status: 503, body: { problem: "busy", retryAfterSeconds: 60 } });
    expect(busy.headers.get("retry-after")).toBe("60");
    expect(await get()).toMatchObject({ status: 503, body: { problem: "busy" } });
    expect(zeffy.requests).toHaveLength(1);
  });

  it.each([
    ["Zeffy's error", { status: 500, body: zeffyErrors.internalError }],
    ["a key Zeffy turns down", { status: 401, body: zeffyErrors.invalidApiKey }],
    ["no answer", new TypeError("fetch failed")],
    ["an answer unlike the spec", { status: 200, body: { object: "list", data: [{ id: 7 }] } }],
  ] as [string, Answer][])(
    "says Zeffy isn't connected right now after %s, and logs why without the key",
    async (_, answer) => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      zeffy.answers.push(answer);
      expect(await get()).toMatchObject({ status: 503, body: { problem: "unreachable" } });
      expect(logged).toHaveBeenCalledTimes(1);
      // As a log prints it.
      expect(inspect(logged.mock.calls, { depth: 10 })).not.toContain(KEY);
    },
  );
});
