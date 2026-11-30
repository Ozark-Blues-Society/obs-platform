// @vitest-environment node
// The event pages' ticket prices (backlog Z-3): how a ticket sale's rates are written out, which are
// left out, and the loader's fallbacks and caching. The loader runs the real Zeffy client against a
// stand-in fetch that answers with the fixtures. Zeffy has no test mode, so a net guard refuses every
// network connection, and the file fails if any test tried one.
import dns from "node:dns";
import net from "node:net";
import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createZeffyClient, ZeffyError, type ZeffyClient } from "./client";
import { donationCampaign, listedCampaign, ticketingCampaign, zeffyErrors } from "./fixtures";
import type { ZeffyCampaign, ZeffyRate } from "./schemas";
import { ZEFFY_STAND_IN_KEY } from "./stand-in";
import {
  createTicketPrices,
  formatAmount,
  onSale,
  PRICES_KEPT_MS,
  PRICES_REVALIDATE_S,
  toTicketPrices,
  type TicketPrice,
} from "./ticket-prices";

const mocks = vi.hoisted(() => ({ cacheLife: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife }));

// --- Net guard -----------------------------------------------------------------------------------

const attempts: string[] = [];

beforeAll(() => {
  vi.spyOn(net.Socket.prototype, "connect").mockImplementation(function (...args: unknown[]) {
    attempts.push(inspect(args[0]));
    throw new Error("Net guard: these tests don't connect anywhere");
  });
  vi.spyOn(dns, "lookup").mockImplementation(((hostname: string) => {
    attempts.push(`DNS ${hostname}`);
    throw new Error(`Net guard: these tests don't look up ${hostname}`);
  }) as unknown as typeof dns.lookup);
});

afterAll(() => {
  vi.restoreAllMocks();
  expect(attempts, "network connections the tests tried").toEqual([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  mocks.cacheLife.mockClear();
});

// --- Fixtures ------------------------------------------------------------------------------------

const [general, vip] = ticketingCampaign.rates;

/** The concert's general admission rate, with changes. */
const rate = (changes: Partial<ZeffyRate>): ZeffyRate => ({ ...general, ...changes });

/** The concert's ticket sale with these rates. */
const withRates = (...rates: ZeffyRate[]): ZeffyCampaign => ({ ...ticketingCampaign, rates });

/** The one price these rates give. */
const priceOf = (changes: Partial<ZeffyRate>) => toTicketPrices(withRates(rate(changes)))[0];

// 2027-01-09 05:59:59 UTC: 11:59:59 PM on Friday, January 8 in Central Time.
const EARLY_BIRD_CLOSES = 1799474399;

describe("formatAmount", () => {
  it("writes cents as dollars, with cents only when there are some", () => {
    expect(formatAmount(2000, "usd")).toBe("$20");
    expect(formatAmount(1250, "usd")).toBe("$12.50");
    expect(formatAmount(99, "USD")).toBe("$0.99");
    expect(formatAmount(150000, "usd")).toBe("$1,500");
  });

  it("writes another currency's own symbol", () => {
    expect(formatAmount(2000, "cad")).toBe("CA$20");
  });

  it.each([
    ["a negative amount", -500, "usd"],
    ["an amount that isn't a number", Number.NaN, "usd"],
    ["a currency code Intl doesn't take", 2000, "dollars"],
  ])("gives nothing for %s", (_case, cents, currency) => {
    expect(formatAmount(cents, currency)).toBeNull();
  });
});

describe("toTicketPrices", () => {
  it("lists a ticket sale's rates in Zeffy's order: name, price and note", () => {
    expect(toTicketPrices(ticketingCampaign)).toEqual([
      {
        id: general.id,
        title: "General admission",
        price: "$20",
        description: null,
        addOn: false,
        closesAt: null,
      },
      {
        id: vip.id,
        title: "VIP",
        price: "$45",
        description: "Front tables",
        addOn: false,
        closesAt: null,
      },
    ]);
    expect(toTicketPrices(withRates(vip, general)).map((price) => price.title)).toEqual([
      "VIP",
      "General admission",
    ]);
  });

  it("never shows availability: seats is the capacity, not the tickets left", () => {
    expect(vip.seats).toBe(40);
    for (const price of toTicketPrices(ticketingCampaign)) {
      expect(Object.keys(price).sort()).toEqual(
        ["addOn", "closesAt", "description", "id", "price", "title"].sort(),
      );
      expect(Object.values(price).some((value) => typeof value === "number")).toBe(false);
    }
  });

  it("says Free for a rate that costs nothing", () => {
    expect(priceOf({ amount: 0 })?.price).toBe("Free");
  });

  it("says Pay what you can, from the minimum when there is one", () => {
    const payWhatYouCan = { is_pay_what_you_can: true, amount: 1500 };
    expect(priceOf({ ...payWhatYouCan, pay_what_you_can_minimum_amount: 1000 })?.price).toBe(
      "Pay what you can, from $10",
    );
    expect(priceOf({ ...payWhatYouCan, pay_what_you_can_minimum_amount: null })?.price).toBe(
      "Pay what you can",
    );
    expect(priceOf({ ...payWhatYouCan, pay_what_you_can_minimum_amount: 0 })?.price).toBe(
      "Pay what you can",
    );
  });

  it("marks an add-on, and gives an early-bird price's closing time", () => {
    expect(priceOf({ title: "Parking pass", amount: 500, is_add_on: true })).toMatchObject({
      title: "Parking pass",
      price: "$5",
      addOn: true,
    });
    expect(priceOf({ early_bird_close_date: EARLY_BIRD_CLOSES })?.closesAt).toBe(
      "2027-01-09T05:59:59.000Z",
    );
  });

  it("trims names and notes, and leaves out an empty note or a closing time that isn't one", () => {
    expect(priceOf({ title: " Balcony ", description: "  " })).toMatchObject({
      title: "Balcony",
      description: null,
    });
    expect(priceOf({ description: " Includes one drink " })?.description).toBe(
      "Includes one drink",
    );
    expect(priceOf({ early_bird_close_date: 1e20 })?.closesAt).toBeNull();
  });

  it("leaves out a rate without a name, or with a price it can't write out", () => {
    const left = (changes: Partial<ZeffyRate>) =>
      toTicketPrices(withRates(rate(changes), vip)).map((price) => price.title);
    expect(left({ title: "  " })).toEqual(["VIP"]);
    expect(left({ currency: "dollars" })).toEqual(["VIP"]);
    expect(left({ amount: -2000 })).toEqual(["VIP"]);
    expect(
      left({ is_pay_what_you_can: true, pay_what_you_can_minimum_amount: 500, currency: "x" }),
    ).toEqual(["VIP"]);
  });

  it("gives none for a deleted or archived campaign, or one without rates", () => {
    expect(toTicketPrices({ ...ticketingCampaign, deleted_at: 1795400000 })).toEqual([]);
    expect(toTicketPrices({ ...ticketingCampaign, is_archived: true })).toEqual([]);
    expect(toTicketPrices(donationCampaign)).toEqual([]);
    // As GET /campaigns lists it: only GET /campaigns/{id} has the rates.
    expect(toTicketPrices(listedCampaign(ticketingCampaign))).toEqual([]);
  });
});

describe("onSale", () => {
  const prices = toTicketPrices(
    withRates(rate({ title: "Early bird", early_bird_close_date: EARLY_BIRD_CLOSES }), vip),
  );
  const at = (seconds: number) => new Date(seconds * 1000);
  const titles = (list: TicketPrice[]) => list.map((price) => price.title);

  it("keeps an early-bird price up to its closing time, and drops it after", () => {
    expect(titles(onSale(prices, at(EARLY_BIRD_CLOSES - 60)))).toEqual(["Early bird", "VIP"]);
    expect(titles(onSale(prices, at(EARLY_BIRD_CLOSES)))).toEqual(["Early bird", "VIP"]);
    expect(titles(onSale(prices, at(EARLY_BIRD_CLOSES + 1)))).toEqual(["VIP"]);
  });
});

// --- The loader ----------------------------------------------------------------------------------

/** A client whose getCampaign is `getCampaign`. */
const fakeClient = (getCampaign: ZeffyClient["getCampaign"]) =>
  ({ getCampaign: vi.fn(getCampaign) }) as unknown as ZeffyClient & {
    getCampaign: ReturnType<typeof vi.fn>;
  };

describe("createTicketPrices", () => {
  let time = 1_800_000_000_000;
  const now = () => time;

  beforeEach(() => {
    time = 1_800_000_000_000;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.mocked(console.error).mockRestore();
  });

  it("gets a ticket sale's prices from Zeffy, waiting out Zeffy's 429s for 5 seconds at most", async () => {
    const client = fakeClient(async () => ticketingCampaign);
    const getClient = vi.fn(() => client);
    const prices = createTicketPrices({ getClient, now });
    expect(await prices.get(ticketingCampaign.id)).toEqual({
      status: "ok",
      prices: toTicketPrices(ticketingCampaign),
    });
    expect(client.getCampaign).toHaveBeenCalledWith(ticketingCampaign.id);
    expect(getClient).toHaveBeenCalledWith({ deadline: time + 5_000 });
  });

  it("says when Zeffy isn't connected, and gives no prices for a campaign Zeffy doesn't have", async () => {
    expect(await createTicketPrices({ getClient: () => null, now }).get("c1")).toEqual({
      status: "not-connected",
    });
    const client = fakeClient(async () => null);
    expect(await createTicketPrices({ getClient: () => client, now }).get("c1")).toEqual({
      status: "ok",
      prices: [],
    });
  });

  it("says when Zeffy fails, without throwing, and logs the failure without the key", async () => {
    const key = "made-up-zeffy-key";
    const fetch = vi.fn(async () => Response.json(zeffyErrors.internalError, { status: 500 }));
    const prices = createTicketPrices({
      getClient: () => createZeffyClient({ apiKey: key, fetch }),
      now,
    });
    expect(await prices.get(ticketingCampaign.id)).toEqual({ status: "failed" });
    expect(console.error).toHaveBeenCalledTimes(1);
    const logged = inspect(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("Loading a Zeffy ticket sale's prices failed");
    expect(logged).toContain("500");
    expect(logged).not.toContain(key);

    const broken = createTicketPrices({
      getClient: () => {
        throw new Error("ZEFFY_API_URL_STAND_IN must be http://127.0.0.1:<port>");
      },
      now,
    });
    expect(await broken.get(ticketingCampaign.id)).toEqual({ status: "failed" });
  });

  it("keeps each answer, a failure too, for a minute, and asks once at a time", async () => {
    let answer: (campaign: ZeffyCampaign) => void = () => {};
    const client = fakeClient(() => new Promise<ZeffyCampaign>((resolve) => (answer = resolve)));
    const prices = createTicketPrices({ getClient: () => client, now });

    // Two pages at once: one request.
    const first = prices.get(ticketingCampaign.id);
    const second = prices.get(ticketingCampaign.id);
    answer(ticketingCampaign);
    expect(await first).toEqual(await second);
    expect(client.getCampaign).toHaveBeenCalledTimes(1);

    time += PRICES_KEPT_MS - 1;
    await prices.get(ticketingCampaign.id);
    expect(client.getCampaign).toHaveBeenCalledTimes(1);
    // Another campaign is its own request.
    void prices.get(donationCampaign.id);
    expect(client.getCampaign).toHaveBeenCalledTimes(2);

    time += 1;
    void prices.get(ticketingCampaign.id);
    expect(client.getCampaign).toHaveBeenCalledTimes(3);

    const failing = fakeClient(async () => {
      throw new ZeffyError("get a campaign", { status: 503 });
    });
    const failed = createTicketPrices({ getClient: () => failing, now });
    expect(await failed.get(ticketingCampaign.id)).toEqual({ status: "failed" });
    time += PRICES_KEPT_MS - 1;
    expect(await failed.get(ticketingCampaign.id)).toEqual({ status: "failed" });
    expect(failing.getCampaign).toHaveBeenCalledTimes(1);
  });
});

describe("loadTicketPrices", () => {
  /** A stand-in for fetch that answers each request with `answer`, and the requests it got. */
  function standInFetch(answer: () => Response) {
    const sent: { url: string; authorization: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        sent.push({
          url: String(input),
          authorization: new Headers(init.headers).get("authorization"),
        });
        return answer();
      }),
    );
    return sent;
  }

  /** The loader with a fresh module, so no answer is kept from another test. */
  async function freshLoader() {
    vi.resetModules();
    return (await import("./ticket-prices")).loadTicketPrices;
  }

  const KEPT_FOR_A_WHILE = { revalidate: PRICES_REVALIDATE_S, expire: 3600 };

  beforeEach(() => {
    vi.stubEnv("ZEFFY_API_KEY", "");
    vi.stubEnv("ZEFFY_API_URL_STAND_IN", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.mocked(console.error).mockRestore();
  });

  it("asks Zeffy with ZEFFY_API_KEY, and keeps the prices for 5 minutes", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "made-up-zeffy-key");
    const sent = standInFetch(() => Response.json(ticketingCampaign));
    const loadTicketPrices = await freshLoader();
    expect(await loadTicketPrices(ticketingCampaign.id)).toEqual(toTicketPrices(ticketingCampaign));
    expect(sent).toEqual([
      {
        url: `https://api.zeffy.com/api/v1/campaigns/${ticketingCampaign.id}`,
        authorization: "Bearer made-up-zeffy-key",
      },
    ]);
    expect(mocks.cacheLife.mock.calls).toEqual([[KEPT_FOR_A_WHILE]]);
  });

  it("asks the e2e stand-in at ZEFFY_API_URL_STAND_IN instead, even with a key", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "made-up-zeffy-key");
    vi.stubEnv("ZEFFY_API_URL_STAND_IN", "http://127.0.0.1:3600");
    const sent = standInFetch(() => Response.json(ticketingCampaign));
    const loadTicketPrices = await freshLoader();
    expect(await loadTicketPrices(ticketingCampaign.id)).toEqual(toTicketPrices(ticketingCampaign));
    expect(sent).toEqual([
      {
        url: `http://127.0.0.1:3600/api/v1/campaigns/${ticketingCampaign.id}`,
        authorization: `Bearer ${ZEFFY_STAND_IN_KEY}`,
      },
    ]);
  });

  it("gives no prices without ZEFFY_API_KEY, asking nobody", async () => {
    const sent = standInFetch(() => Response.json(ticketingCampaign));
    const loadTicketPrices = await freshLoader();
    expect(await loadTicketPrices(ticketingCampaign.id)).toEqual([]);
    expect(sent).toEqual([]);
    expect(mocks.cacheLife.mock.calls).toEqual([[KEPT_FOR_A_WHILE]]);
  });

  it.each([
    ["fails", () => Response.json(zeffyErrors.internalError, { status: 500 })],
    [
      "asks for a minute's wait",
      () =>
        Response.json(zeffyErrors.rateLimitExceeded, {
          status: 429,
          headers: { "retry-after": "60" },
        }),
    ],
    [
      "answers what the spec doesn't allow",
      () => Response.json({ ...ticketingCampaign, rates: 3 }),
    ],
  ])("gives no prices when Zeffy %s, and asks again after a minute", async (_case, answer) => {
    vi.stubEnv("ZEFFY_API_KEY", "made-up-zeffy-key");
    const sent = standInFetch(answer);
    const loadTicketPrices = await freshLoader();
    expect(await loadTicketPrices(ticketingCampaign.id)).toEqual([]);
    // A 429 that asks for longer than a visitor waits fails at once.
    expect(sent).toHaveLength(1);
    expect(mocks.cacheLife.mock.calls).toEqual([["minutes"]]);
  });
});
