// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/auth/roles";
import { ZeffyError, type ZeffyClient } from "./client";
import {
  donationCampaign,
  listedCampaign,
  membershipCampaign,
  membershipV2Campaign,
  ticketingCampaign,
} from "./fixtures";
import type { ZeffyCampaign } from "./schemas";
import {
  LIST_KEPT_MS,
  createTicketSales,
  seesTicketSales,
  toImportableTicketSale,
  toTicketSale,
  type TicketSalesResult,
} from "./ticket-sales";

const roles = vi.hoisted(() => ({ held: [] as Role[] }));
vi.mock("@/lib/auth/user", () => ({ getRoles: async () => roles.held }));

/** The ticketing campaign as GET /campaigns lists it, with changes. */
function campaign(changes: Partial<ZeffyCampaign> = {}): ZeffyCampaign {
  return { ...listedCampaign(ticketingCampaign), ...changes };
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

afterEach(() => {
  vi.restoreAllMocks();
});

describe("toTicketSale", () => {
  it("takes a ticketing campaign's id, title, public page and dates", () => {
    expect(toTicketSale(campaign())).toEqual({
      id: ticketingCampaign.id,
      title: "Winter Blues Weekend",
      url: ticketingCampaign.url,
      dates: ticketingCampaign.occurrences.map((occurrence) => iso(occurrence.start)),
    });
  });

  it("leaves out the membership form, donation forms, and campaigns that can't be linked", () => {
    expect(toTicketSale(listedCampaign(membershipCampaign))).toBeNull();
    // The category Zeffy gives the real membership form, and any other that starts with
    // "membership", whatever its case.
    expect(toTicketSale(listedCampaign(membershipV2Campaign))).toBeNull();
    expect(toTicketSale(campaign({ category: "MEMBERSHIPV2" }))).toBeNull();
    expect(toTicketSale(campaign({ category: "membership_v3" }))).toBeNull();
    expect(toTicketSale(listedCampaign(donationCampaign))).toBeNull();
    expect(toTicketSale(campaign({ is_archived: true }))).toBeNull();
    expect(toTicketSale(campaign({ deleted_at: 1795400000 }))).toBeNull();
    expect(toTicketSale(campaign({ url: null }))).toBeNull();
    expect(toTicketSale(campaign({ url: "http://example.com/zeffy/x" }))).toBeNull();
    expect(toTicketSale(campaign({ id: "../payments" }))).toBeNull();
  });

  it("lists the dates earliest first, without archived ones, or the campaign's start without any", () => {
    const [first, second] = ticketingCampaign.occurrences;
    expect(toTicketSale(campaign({ occurrences: [second, first] }))?.dates).toEqual([
      iso(first.start),
      iso(second.start),
    ]);
    expect(
      toTicketSale(campaign({ occurrences: [first, { ...second, is_archived: true }] }))?.dates,
    ).toEqual([iso(first.start)]);
    expect(toTicketSale(campaign({ occurrences: [] }))?.dates).toEqual([
      iso(ticketingCampaign.start_date),
    ]);
    expect(toTicketSale(campaign({ occurrences: [], start_date: null }))?.dates).toEqual([]);
  });
});

describe("toImportableTicketSale", () => {
  it("adds the campaign's description, for the import, and leaves out the same campaigns", () => {
    expect(toImportableTicketSale(campaign())).toEqual({
      ...toTicketSale(campaign()),
      description: "Two nights of Ozarks blues.",
    });
    expect(toImportableTicketSale(campaign({ description: "" }))?.description).toBe("");
    expect(toImportableTicketSale(listedCampaign(membershipCampaign))).toBeNull();
    expect(toImportableTicketSale(listedCampaign(membershipV2Campaign))).toBeNull();
    expect(toImportableTicketSale(campaign({ is_archived: true }))).toBeNull();
  });
});

describe("createTicketSales", () => {
  /** A Zeffy client that answers listCampaigns as told, and the clock the list reads. */
  function setUp(answer: () => Promise<ZeffyCampaign[]>) {
    const clock = { now: 1_800_000_000_000 };
    const listCampaigns = vi.fn(answer);
    const getClient = vi.fn(() => ({ listCampaigns }) as unknown as ZeffyClient);
    const sales = createTicketSales({ getClient, now: () => clock.now });
    return { clock, listCampaigns, getClient, sales };
  }

  const ok = (ids: string[]): TicketSalesResult => ({
    status: "ok",
    sales: ids.map((id) => expect.objectContaining({ id })),
  });

  it("says Zeffy isn't connected without an API key", async () => {
    const sales = createTicketSales({ getClient: () => null });
    expect(await sales.list()).toEqual({ status: "not-connected" });
  });

  it("lists the newest campaign first, and gives the client a few seconds for Zeffy's 429s", async () => {
    const older = campaign({ id: "campaign-older", created: ticketingCampaign.created - 86400 });
    const newer = campaign({ id: "campaign-newer", created: ticketingCampaign.created + 86400 });
    const { sales, getClient, clock } = setUp(async () => [
      older,
      listedCampaign(membershipV2Campaign),
      newer,
    ]);
    expect(await sales.list()).toEqual(ok(["campaign-newer", "campaign-older"]));
    expect(getClient).toHaveBeenCalledWith({ deadline: clock.now + 5_000 });
    // Each with its description, for the import (the picker's route leaves it out).
    expect(await sales.list()).toMatchObject({
      sales: [{ description: older.description }, { description: newer.description }],
    });
  });

  it("keeps the list for a minute, and asks Zeffy once for requests at the same time", async () => {
    const { sales, listCampaigns, clock } = setUp(async () => [campaign()]);
    const [first, second] = await Promise.all([sales.list(), sales.list()]);
    expect(first).toEqual(ok([ticketingCampaign.id]));
    expect(second).toEqual(first);
    expect(listCampaigns).toHaveBeenCalledTimes(1);

    clock.now += LIST_KEPT_MS - 1;
    await sales.list();
    expect(listCampaigns).toHaveBeenCalledTimes(1);
    clock.now += 1;
    await sales.list();
    expect(listCampaigns).toHaveBeenCalledTimes(2);
  });

  it("after a 429, says Zeffy is busy and asks it nothing until its Retry-After has passed", async () => {
    const tooMany = new ZeffyError("list campaigns", {
      status: 429,
      code: "rate_limit_exceeded",
      retryAfterSeconds: 60,
    });
    const { sales, listCampaigns, clock } = setUp(async () => {
      throw tooMany;
    });
    expect(await sales.list()).toEqual({ status: "busy", retryAfterSeconds: 60 });
    clock.now += 45_500;
    expect(await sales.list()).toEqual({ status: "busy", retryAfterSeconds: 15 });
    expect(listCampaigns).toHaveBeenCalledTimes(1);

    clock.now += 14_500;
    listCampaigns.mockResolvedValueOnce([campaign()]);
    expect(await sales.list()).toEqual(ok([ticketingCampaign.id]));
    expect(listCampaigns).toHaveBeenCalledTimes(2);
  });

  it("waits out Zeffy's minute when its 429 doesn't say how long", async () => {
    const { sales } = setUp(async () => {
      throw new ZeffyError("list campaigns", { status: 429 });
    });
    expect(await sales.list()).toEqual({ status: "busy", retryAfterSeconds: 60 });
  });

  it("says Zeffy can't be reached when it fails, logs why, and asks again next time", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new ZeffyError("list campaigns", {
      status: 401,
      code: "invalid_api_key",
      message: "The bearer token is not a valid API key.",
    });
    const { sales, listCampaigns } = setUp(async () => {
      throw failure;
    });
    expect(await sales.list()).toEqual({ status: "unreachable" });
    expect(logged).toHaveBeenCalledWith("Listing Zeffy's ticketing campaigns failed:", failure);
    await sales.list();
    expect(listCampaigns).toHaveBeenCalledTimes(2);
  });
});

describe("seesTicketSales", () => {
  it.each([
    [["editor"], true],
    [["admin"], true],
    [["moderator", "editor"], true],
    [["moderator"], false],
    [["membership_manager"], false],
    [[], false],
  ] as [Role[], boolean][])("with the roles %j: %s", async (held, allowed) => {
    roles.held = held;
    expect(await seesTicketSales("00000000-0000-4000-8100-000000000001")).toBe(allowed);
  });
});
