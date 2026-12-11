// @vitest-environment node
// My tickets on My Account (backlog Z-5): which of a member's Zeffy payments are ticket purchases and
// what each shows, the own-contact rule, and the loader's fallbacks and caching. The loader runs the
// real Zeffy client against a stand-in fetch that answers with the fixtures. Zeffy has no test mode,
// so a net guard refuses every network connection, and the file fails if any test tried one.
import dns from "node:dns";
import net from "node:net";
import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createZeffyClient, type ZeffyClientOptions } from "./client";
import {
  donationPayment,
  donorContact,
  memberContact,
  recurringMembershipPayment,
  ticketingCampaign,
  ticketPayment,
  zeffyErrors,
  zeffyList,
} from "./fixtures";
import { syntheticZeffyId as id } from "./level-mapping";
import {
  createMyTickets,
  myTicketsFrom,
  ownContactIds,
  TICKETS_KEPT_MS,
  toMyTicket,
  UNNAMED_TICKET,
  UNTITLED_SALE,
  type MyTicket,
} from "./my-tickets";
import type { ZeffyContact, ZeffyPayment, ZeffyPaymentItem } from "./schemas";
import { ZEFFY_STAND_IN_KEY } from "./stand-in";

const mocks = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/auth/user", () => ({ requireUser: mocks.requireUser }));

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
  mocks.requireUser.mockReset();
});

// --- Fixtures ------------------------------------------------------------------------------------

/** Sam bought ticketPayment, the concert's tickets, and donationPayment. */
const SAM = donorContact;
/** Jesse bought recurringMembershipPayment, an Individual membership on the membership form. */
const JESSE = memberContact;

/** Sam's two general admission tickets for the concert, as My tickets lists them. */
const SAMS_CONCERT: MyTicket = {
  id: ticketPayment.id,
  title: ticketingCampaign.title,
  boughtAt: new Date(ticketPayment.created * 1000).toISOString(),
  tickets: [{ title: "General admission", quantity: 2 }],
  pending: false,
  refund: null,
  receiptUrl: ticketPayment.receipt_url,
};

/** A ticket purchase like Sam's, with changes. */
const purchase = (changes: Partial<ZeffyPayment>): ZeffyPayment => ({
  ...ticketPayment,
  ...changes,
});

/** A general admission ticket of Sam's purchase, with changes. */
const item = (changes: Partial<ZeffyPaymentItem> = {}): ZeffyPaymentItem => ({
  ...ticketPayment.items[0],
  ...changes,
});

/** Jesse's VIP ticket for the concert, bought a day after Sam's. */
const jessesConcert = purchase({
  id: id("payment", 80),
  created: ticketPayment.created + 86_400,
  contact: JESSE.id,
  buyer: { ...ticketPayment.buyer, email: JESSE.email, first_name: "Jesse", last_name: "Carter" },
  items: [item({ id: id("item", 80), rate_title: "VIP", contact_id: JESSE.id })],
  receipt_url: "https://example.com/zeffy/receipts/80",
});

// --- Tests ---------------------------------------------------------------------------------------

describe("toMyTicket", () => {
  it("shows a ticket purchase: the sale's title, the day it was bought, its tickets and the receipt", () => {
    expect(toMyTicket(ticketPayment)).toEqual(SAMS_CONCERT);
  });

  it("counts the tickets by rate in Zeffy's order, and names variants and unnamed rates", () => {
    const ticket = toMyTicket(
      purchase({
        items: [
          item({ rate_title: "VIP" }),
          item(),
          item({ rate_title: "VIP" }),
          item({ rate_title: "Large", parent_rate_title: "T-shirt" }),
          item({ rate_title: null, parent_rate_title: "Poster" }),
          item({ rate_title: null }),
          item({ rate_title: "  " }),
          // Not tickets: an extra donation and a donation.
          item({ type: "additional_donation", rate_title: null }),
          item({ type: "donation", rate_title: null }),
        ],
      }),
    );
    expect(ticket?.tickets).toEqual([
      { title: "VIP", quantity: 2 },
      { title: "General admission", quantity: 1 },
      { title: "T-shirt (Large)", quantity: 1 },
      { title: "Poster", quantity: 1 },
      { title: UNNAMED_TICKET, quantity: 2 },
    ]);
  });

  it.each([
    ["the membership form, a ticketing campaign too", recurringMembershipPayment],
    [
      "the membership form under a category like the real one's",
      { ...ticketPayment, campaign_category: "MembershipV2" },
    ],
    ["a donation", donationPayment],
    ["a payment on another kind of form", purchase({ campaign_type: "donation_form" })],
    ["a failed payment", purchase({ status: "failed" })],
    ["a status Zeffy may add later", purchase({ status: "requires_action" })],
    ["a payment with no ticket", purchase({ items: [item({ type: "additional_donation" })] })],
    ["a payment with no items", purchase({ items: [] })],
  ])("leaves out %s", (_case, payment) => {
    expect(toMyTicket(payment)).toBeNull();
  });

  it("says when a payment is still pending, or refunded in part or in full", () => {
    expect(toMyTicket(purchase({ status: "pending" }))).toEqual({ ...SAMS_CONCERT, pending: true });
    expect(toMyTicket(purchase({ refund_status: "partial" }))?.refund).toBe("partial");
    expect(toMyTicket(purchase({ refund_status: "full" }))?.refund).toBe("full");
    expect(toMyTicket(purchase({ refund_status: "none" }))?.refund).toBeNull();
  });

  it.each([
    [null, null],
    ["", null],
    ["http://example.com/zeffy/receipts/5", null],
    ["javascript:alert(1)", null],
    ["not an address", null],
    ["https://www.zeffy.com/en-US/receipts/5", "https://www.zeffy.com/en-US/receipts/5"],
  ])("links the receipt %j only when it's an https address", (receipt, expected) => {
    expect(toMyTicket(purchase({ receipt_url: receipt }))?.receiptUrl).toBe(expected);
  });

  it("names a ticket sale that has no title on Zeffy", () => {
    expect(toMyTicket(purchase({ description: null }))?.title).toBe(UNTITLED_SALE);
    expect(toMyTicket(purchase({ description: "  " }))?.title).toBe(UNTITLED_SALE);
    expect(toMyTicket(purchase({ description: " Winter Blues " }))?.title).toBe("Winter Blues");
  });
});

describe("the own-contact rule", () => {
  it("counts a contact only when its own address is the member's, whatever its case", () => {
    const noAddress = { ...JESSE, id: id("contact", 7), email: null };
    expect(ownContactIds([SAM, JESSE, noAddress], " Sam.Rivera@EXAMPLE.com")).toEqual(
      new Set([SAM.id]),
    );
  });

  it("never counts a contact Zeffy found by a secondary address, which can be someone else's", () => {
    // Zeffy's filter matched Sam's contact on a secondary address: Jesse's.
    expect(ownContactIds([SAM], JESSE.email)).toEqual(new Set());
  });

  it("lists only the purchases one of the member's contacts bought, newest first", () => {
    const later = purchase({ id: id("payment", 81), created: ticketPayment.created + 3600 });
    const noBuyer = purchase({ id: id("payment", 82), contact: null });
    const { tickets, unreadable } = myTicketsFrom(
      [ticketPayment, jessesConcert, noBuyer, later, donationPayment],
      new Set([SAM.id]),
    );
    expect(tickets).toEqual([
      { ...SAMS_CONCERT, id: later.id, boughtAt: new Date(later.created * 1000).toISOString() },
      SAMS_CONCERT,
    ]);
    expect(unreadable).toEqual([]);
  });

  it("reads payments leniently, and names an unreadable one's fields, never their values", () => {
    // A question type the spec snapshot's payments don't list (its campaigns do).
    const addressQuestion = purchase({
      buyer_questions: [{ question: "Address", type: "address", answer: "100 Example Street" }],
    } as unknown as Partial<ZeffyPayment>);
    const noItems: Record<string, unknown> = { ...purchase({ id: id("payment", 83) }) };
    delete noItems.items;
    const textDate = { ...purchase({ id: id("payment", 84) }), created: "a secret date" };

    const { tickets, unreadable } = myTicketsFrom(
      [addressQuestion, noItems, textDate, null],
      new Set([SAM.id]),
    );

    expect(tickets).toEqual([SAMS_CONCERT]);
    expect(unreadable).toEqual([
      `${id("payment", 83)}: items`,
      `${id("payment", 84)}: created`,
      "a payment: the payment",
    ]);
    expect(inspect(unreadable)).not.toContain("a secret date");
  });
});

describe("createMyTickets", () => {
  type Sent = { path: string; query: Record<string, string> };
  type Holding = { contact: ZeffyContact; secondary?: string[] };

  /** Zeffy as these tests play it: contacts found by any of their addresses, and their payments. */
  function zeffyHolding(contacts: Holding[], payments: ZeffyPayment[]) {
    return (url: URL): Response => {
      const email = url.searchParams.get("email");
      const contact = url.searchParams.get("contact");
      if (url.pathname === "/api/v1/contacts") {
        const found = contacts.filter(
          (each) => each.contact.email === email || each.secondary?.includes(email ?? ""),
        );
        return Response.json(zeffyList(found.map((each) => each.contact)));
      }
      if (url.pathname === "/api/v1/payments") {
        return Response.json(zeffyList(payments.filter((payment) => payment.contact === contact)));
      }
      return Response.json(zeffyErrors.resourceNotFound, { status: 404 });
    };
  }

  /** A loader whose Zeffy client sends its requests to `answer`, and the requests it sent. */
  function loaderAnswering(answer: (url: URL) => Response, now?: () => number) {
    const sent: Sent[] = [];
    const getClient = vi.fn((options: Pick<ZeffyClientOptions, "deadline">) =>
      createZeffyClient({
        ...options,
        apiKey: "made-up-zeffy-key",
        fetch: async (input: string | URL | Request) => {
          const url = new URL(String(input));
          sent.push({ path: url.pathname, query: Object.fromEntries(url.searchParams) });
          return answer(url);
        },
      }),
    );
    return { myTickets: createMyTickets({ getClient, now }), getClient, sent };
  }

  const sam = { id: "member-sam", email: SAM.email };
  const jesse = { id: "member-jesse", email: JESSE.email };

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.mocked(console.error).mockRestore();
  });

  it("finds the member's contact by the address they sign in with, then lists its payments", async () => {
    const zeffy = zeffyHolding(
      [{ contact: SAM }, { contact: JESSE }],
      [ticketPayment, donationPayment, recurringMembershipPayment, jessesConcert],
    );
    const { myTickets, sent } = loaderAnswering(zeffy);

    expect(await myTickets.get(sam)).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
    expect(sent).toEqual([
      { path: "/api/v1/contacts", query: { email: SAM.email, limit: "100" } },
      { path: "/api/v1/payments", query: { contact: SAM.id, limit: "100" } },
    ]);
  });

  it("gives each member their own tickets and never another's", async () => {
    const zeffy = zeffyHolding(
      [{ contact: SAM }, { contact: JESSE }],
      [ticketPayment, recurringMembershipPayment, jessesConcert],
    );
    const { myTickets, sent } = loaderAnswering(zeffy);

    const jessesTickets = await myTickets.get(jesse);
    expect(jessesTickets).toEqual({ status: "ok", tickets: [toMyTicket(jessesConcert)] });
    expect(inspect(jessesTickets)).not.toContain(ticketPayment.id);
    expect(await myTickets.get(sam)).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
    // Each lookup was for the member's own address and contact.
    expect(sent.map((request) => request.query.email ?? request.query.contact)).toEqual([
      JESSE.email,
      JESSE.id,
      SAM.email,
      SAM.id,
    ]);
  });

  it("shows nobody the tickets of a contact Zeffy found by a secondary address", async () => {
    // Jesse's address is a secondary one on Sam's contact, a household's shared one, say.
    const zeffy = zeffyHolding([{ contact: SAM, secondary: [JESSE.email!] }], [ticketPayment]);
    const { myTickets, sent } = loaderAnswering(zeffy);

    expect(await myTickets.get(jesse)).toEqual({ status: "ok", tickets: [] });
    expect(sent.map((request) => request.path)).toEqual(["/api/v1/contacts"]);
  });

  it("drops the payments of other contacts, even when Zeffy sends them", async () => {
    // A Zeffy that ignores the contact filter.
    const everything = (url: URL) =>
      url.pathname === "/api/v1/contacts"
        ? Response.json(zeffyList([SAM]))
        : Response.json(zeffyList([jessesConcert, ticketPayment]));
    const { myTickets } = loaderAnswering(everything);

    expect(await myTickets.get(sam)).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
  });

  it("lists nothing for a member Zeffy has no contact for", async () => {
    const { myTickets, sent } = loaderAnswering(zeffyHolding([{ contact: JESSE }], []));

    expect(await myTickets.get(sam)).toEqual({ status: "ok", tickets: [] });
    expect(sent).toHaveLength(1);
  });

  it("says Zeffy isn't connected when there's no client, and asks nobody", async () => {
    const getClient = vi.fn(() => null);
    expect(await createMyTickets({ getClient }).get(sam)).toEqual({ status: "not-connected" });
  });

  it("gives Zeffy 5 seconds at most, its 429s included", async () => {
    const { myTickets, getClient } = loaderAnswering(zeffyHolding([], []), () => 1_000_000);
    await myTickets.get(sam);
    expect(getClient).toHaveBeenCalledWith({ deadline: 1_005_000 });
  });

  type Fault = { contacts?: 500 | 429 | "malformed"; payments?: 500 };

  it.each<[string, Fault]>([
    ["fails on the contact", { contacts: 500 }],
    ["fails on the payments", { payments: 500 }],
    ["asks for a minute's wait", { contacts: 429 }],
    ["answers what the spec doesn't allow", { contacts: "malformed" }],
  ])("says the tickets can't be shown when Zeffy %s, logging no address", async (_case, fault) => {
    const answer = (url: URL): Response => {
      const which = url.pathname === "/api/v1/contacts" ? fault.contacts : fault.payments;
      if (which === 500) return Response.json(zeffyErrors.internalError, { status: 500 });
      if (which === 429) {
        return Response.json(zeffyErrors.rateLimitExceeded, {
          status: 429,
          headers: { "retry-after": "60" },
        });
      }
      if (which === "malformed") return Response.json({ object: "list", data: "Sam" });
      return zeffyHolding([{ contact: SAM }], [ticketPayment])(url);
    };
    const { myTickets, sent } = loaderAnswering(answer);

    expect(await myTickets.get(sam)).toEqual({ status: "failed" });
    // A 429 that asks for longer than a member waits fails at once.
    expect(sent.length).toBeLessThanOrEqual(2);
    const logged = inspect(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("member-sam");
    expect(logged).not.toContain(SAM.email);
  });

  it("logs the payments it can't read, by id and field, and lists the rest", async () => {
    const broken = { ...jessesConcert, id: id("payment", 85), contact: SAM.id, items: "two" };
    const answer = (url: URL) =>
      url.pathname === "/api/v1/contacts"
        ? Response.json(zeffyList([SAM]))
        : Response.json(zeffyList([broken, ticketPayment]));
    const { myTickets } = loaderAnswering(answer);

    expect(await myTickets.get(sam)).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
    const logged = inspect(vi.mocked(console.error).mock.calls);
    expect(logged).toContain(`${id("payment", 85)}: items`);
    expect(logged).not.toContain(SAM.email);
  });

  it("keeps a member's tickets for a minute, and asks Zeffy about them once at a time", async () => {
    let time = 1_000_000;
    const zeffy = zeffyHolding([{ contact: SAM }], [ticketPayment]);
    const { myTickets, sent } = loaderAnswering(zeffy, () => time);

    const [first, second] = await Promise.all([myTickets.get(sam), myTickets.get(sam)]);
    expect(first).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
    expect(second).toBe(first);
    expect(sent).toHaveLength(2);

    time += TICKETS_KEPT_MS - 1;
    expect(await myTickets.get({ ...sam, email: SAM.email!.toUpperCase() })).toBe(first);
    expect(sent).toHaveLength(2);

    time += 1;
    expect(await myTickets.get(sam)).toEqual(first);
    expect(sent).toHaveLength(4);
  });

  it("keeps them per member and address, so no answer serves anyone else", async () => {
    const zeffy = zeffyHolding([{ contact: SAM }, { contact: JESSE }], [ticketPayment]);
    const { myTickets, sent } = loaderAnswering(zeffy, () => 1_000_000);

    await myTickets.get(sam);
    // Another member with the same address, as after Sam moved to a new one and someone took the old.
    expect(await myTickets.get({ id: "member-new", email: SAM.email! })).toEqual({
      status: "ok",
      tickets: [SAMS_CONCERT],
    });
    // Sam with a new address.
    expect(await myTickets.get({ ...sam, email: JESSE.email! })).toEqual({
      status: "ok",
      tickets: [],
    });
    expect(sent.filter((request) => request.path === "/api/v1/contacts")).toHaveLength(3);
  });

  it("keeps a failure for a minute too, then asks again", async () => {
    let time = 1_000_000;
    let failing = true;
    const zeffy = zeffyHolding([{ contact: SAM }], [ticketPayment]);
    const answer = (url: URL) =>
      failing ? Response.json(zeffyErrors.internalError, { status: 500 }) : zeffy(url);
    const { myTickets, sent } = loaderAnswering(answer, () => time);

    expect(await myTickets.get(sam)).toEqual({ status: "failed" });
    failing = false;
    expect(await myTickets.get(sam)).toEqual({ status: "failed" });
    expect(sent).toHaveLength(1);

    time += TICKETS_KEPT_MS;
    expect(await myTickets.get(sam)).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
  });
});

describe("loadMyTickets", () => {
  /** A stand-in for fetch that answers as Zeffy holding Sam's contact and payments. */
  function standInFetch() {
    const sent: { url: string; authorization: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        sent.push({ url: url.href, authorization: new Headers(init.headers).get("authorization") });
        return url.pathname.endsWith("/contacts")
          ? Response.json(zeffyList([SAM]))
          : Response.json(zeffyList([ticketPayment, donationPayment]));
      }),
    );
    return sent;
  }

  /** The loader with a fresh module, so no answer is kept from another test. */
  async function freshLoader() {
    vi.resetModules();
    return (await import("./my-tickets")).loadMyTickets;
  }

  const contactsQuery = `contacts?email=${encodeURIComponent(SAM.email!)}&limit=100`;
  const paymentsQuery = `payments?contact=${SAM.id}&limit=100`;

  beforeEach(() => {
    vi.stubEnv("ZEFFY_API_KEY", "");
    vi.stubEnv("ZEFFY_API_URL_STAND_IN", "");
    mocks.requireUser.mockResolvedValue({ id: "member-sam", email: SAM.email });
  });

  it("asks Zeffy about the signed-in member, by the address in their session", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "made-up-zeffy-key");
    const sent = standInFetch();
    const loadMyTickets = await freshLoader();

    expect(await loadMyTickets()).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
    expect(mocks.requireUser).toHaveBeenCalledWith("/account");
    expect(sent).toEqual([
      {
        url: `https://api.zeffy.com/api/v1/${contactsQuery}`,
        authorization: "Bearer made-up-zeffy-key",
      },
      {
        url: `https://api.zeffy.com/api/v1/${paymentsQuery}`,
        authorization: "Bearer made-up-zeffy-key",
      },
    ]);
  });

  it("asks the e2e stand-in at ZEFFY_API_URL_STAND_IN instead, even with a key", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "made-up-zeffy-key");
    vi.stubEnv("ZEFFY_API_URL_STAND_IN", "http://127.0.0.1:3600");
    const sent = standInFetch();
    const loadMyTickets = await freshLoader();

    expect(await loadMyTickets()).toEqual({ status: "ok", tickets: [SAMS_CONCERT] });
    expect(sent.map((request) => request.url)).toEqual([
      `http://127.0.0.1:3600/api/v1/${contactsQuery}`,
      `http://127.0.0.1:3600/api/v1/${paymentsQuery}`,
    ]);
    expect(sent[0].authorization).toBe(`Bearer ${ZEFFY_STAND_IN_KEY}`);
  });

  it("says Zeffy isn't connected without ZEFFY_API_KEY, and asks nobody", async () => {
    const sent = standInFetch();
    const loadMyTickets = await freshLoader();

    expect(await loadMyTickets()).toEqual({ status: "not-connected" });
    expect(sent).toEqual([]);
  });

  it("lists nothing, asking nobody, for a member whose session has no address", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "made-up-zeffy-key");
    mocks.requireUser.mockResolvedValue({ id: "member-sam", email: null });
    const sent = standInFetch();
    const loadMyTickets = await freshLoader();

    expect(await loadMyTickets()).toEqual({ status: "ok", tickets: [] });
    expect(sent).toEqual([]);
  });
});
