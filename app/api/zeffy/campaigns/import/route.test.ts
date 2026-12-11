// @vitest-environment node
// The import's route with the real Zeffy client (lib/zeffy/client.ts) and list
// (lib/zeffy/ticket-sales.ts), answered by a stand-in for Zeffy's API built from the spec
// snapshot's fixtures: nothing here reaches Zeffy, and the key is a made-up one.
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
import type { TicketSalesImportList } from "@/lib/zeffy/ticket-sale-import";

const KEY = "zeffy-made-up-key-for-import-route-tests";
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
  requests: [] as { url: string; method: string; authorization: string | null }[],
};
// Everything the routes answered, headers included, to check the key is in none of it.
const answered: string[] = [];

function standIn(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  zeffy.requests.push({
    url,
    method: init?.method ?? "GET",
    authorization: new Headers(init?.headers).get("authorization"),
  });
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(zeffy.answers, "answers the test queued but Zeffy wasn't asked for").toEqual([]);
  for (const text of answered) expect(text).not.toContain(KEY);
  // Only reads, with the key, from Zeffy's API.
  for (const request of zeffy.requests) {
    expect(request.url.startsWith("https://api.zeffy.com/api/v1/campaigns?")).toBe(true);
    expect(request.method).toBe("GET");
    expect(request.authorization).toBe(`Bearer ${KEY}`);
  }
});

async function read(response: Response) {
  const text = await response.text();
  answered.push(text, JSON.stringify([...response.headers]));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return { status: response.status, body: JSON.parse(text) as unknown, headers: response.headers };
}

async function get() {
  const { GET } = await import("./route");
  return read(await GET());
}

/** A ticket sale of the test's own: the n-th, created n minutes after the fixture's. */
function show(n: number, description = `Show ${n}, live.`): ZeffyCampaign {
  return {
    ...listedCampaign(ticketingCampaign),
    id: syntheticZeffyId("campaign", 100 + n),
    title: `Show ${n}`,
    description,
    url: `https://example.com/zeffy/show-${n}`,
    created: ticketingCampaign.created + n * 60,
  };
}

const page = (data: ZeffyCampaign[], nextCursor: string | null = null): Answer => ({
  status: 200,
  body: zeffyList(data, nextCursor),
});

describe("who can have the ticket sales", () => {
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
    "gives them to a member with the roles %j",
    async (roles) => {
      site.roles = roles;
      zeffy.answers.push(page([listedCampaign(ticketingCampaign)]));
      expect(await get()).toMatchObject({ status: 200 });
    },
  );
});

describe("the ticket sales", () => {
  it("hold each one's id, title, public page, dates and description, and nothing else", async () => {
    // The membership form, with the category Zeffy gives the real one, isn't a ticket sale.
    zeffy.answers.push(
      page([listedCampaign(membershipV2Campaign), listedCampaign(ticketingCampaign)]),
    );
    const { body, headers } = await get();
    expect(body).toEqual({
      sales: [
        {
          id: ticketingCampaign.id,
          title: ticketingCampaign.title,
          url: ticketingCampaign.url,
          dates: ticketingCampaign.occurrences.map((occurrence) =>
            new Date(occurrence.start * 1000).toISOString(),
          ),
          description: "Two nights of Ozarks blues.",
        },
      ],
    } satisfies TicketSalesImportList);
    expect(headers.get("x-robots-tag")).toBe("noindex");
  });

  it("come all at once, the newest first, following Zeffy's pages", async () => {
    const shows = Array.from({ length: 13 }, (_, i) => show(i + 1));
    zeffy.answers.push(
      page([...shows.slice(0, 7), listedCampaign(membershipCampaign)], "cursor-1"),
      page([listedCampaign(donationCampaign), ...shows.slice(7)]),
    );
    const { body } = await get();
    expect((body as TicketSalesImportList).sales.map((sale) => sale.title)).toEqual(
      Array.from({ length: 13 }, (_, i) => `Show ${13 - i}`),
    );
    expect(zeffy.requests.map((request) => new URL(request.url).search)).toEqual([
      "?limit=100",
      "?limit=100&starting_after=cursor-1",
    ]);
  });

  it("are an empty list when Zeffy has none", async () => {
    zeffy.answers.push(page([listedCampaign(donationCampaign)]));
    expect(await get()).toMatchObject({ status: 200, body: { sales: [] } });
  });

  it("share the picker's list from Zeffy: one request for both within a minute", async () => {
    zeffy.answers.push(page([show(1, "HTML <p>description</p>")]));
    const picker = await import("../route");
    const pickerPage = await read(await picker.GET(new Request("http://localhost/x?page=1")));
    expect(pickerPage.body).toMatchObject({ total: 1 });
    // The picker's page leaves the description out.
    expect(JSON.stringify(pickerPage.body)).not.toContain("description");
    expect(await get()).toMatchObject({
      status: 200,
      body: { sales: [{ title: "Show 1", description: "HTML <p>description</p>" }] },
    });
    expect(zeffy.requests).toHaveLength(1);
  });
});

describe("when Zeffy can't give the ticket sales", () => {
  it("says Zeffy isn't connected without ZEFFY_API_KEY", async () => {
    site.zeffyKey = undefined;
    expect(await get()).toMatchObject({ status: 503, body: { problem: "not-connected" } });
    expect(zeffy.requests).toEqual([]);
  });

  it("says Zeffy is busy after a long 429, with Retry-After", async () => {
    zeffy.answers.push({
      status: 429,
      body: zeffyErrors.rateLimitExceeded,
      headers: { "retry-after": "60" },
    });
    const busy = await get();
    expect(busy).toMatchObject({ status: 503, body: { problem: "busy", retryAfterSeconds: 60 } });
    expect(busy.headers.get("retry-after")).toBe("60");
  });

  it.each([
    ["Zeffy's error", { status: 500, body: zeffyErrors.internalError }],
    ["a key Zeffy turns down", { status: 401, body: zeffyErrors.invalidApiKey }],
    ["no answer", new TypeError("fetch failed")],
  ] as [string, Answer][])(
    "says Zeffy can't be reached after %s, without Zeffy's message or the key",
    async (_, answer) => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      zeffy.answers.push(answer);
      const { status, body } = await get();
      expect({ status, body }).toEqual({ status: 503, body: { problem: "unreachable" } });
      expect(logged).toHaveBeenCalledTimes(1);
      expect(inspect(logged.mock.calls, { depth: 10 })).not.toContain(KEY);
    },
  );
});
