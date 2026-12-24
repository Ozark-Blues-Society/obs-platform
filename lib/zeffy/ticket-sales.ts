// The Society's ticket sales on Zeffy (backlog Z-1): its ticketing campaigns, for the Content
// Studio's picker (app/api/zeffy/campaigns/route.ts) and its import (Z-2,
// app/api/zeffy/campaigns/import/route.ts). Not the membership form, which Zeffy also keeps as a
// ticketing campaign (lib/zeffy/campaign-category.ts), and not archived or deleted campaigns, or
// ones without a public page to link to.
//
// Zeffy allows 100 requests a minute per organization, shared with everything else the site asks
// it. So the list is kept for a minute and fetched once at a time, however many editors open the
// picker, and after a 429 Zeffy is asked nothing until its Retry-After has passed. Each server
// instance keeps its own copy.
import "server-only";
import { getRoles } from "@/lib/auth/user";
import { isMembershipCategory } from "./campaign-category";
import { getZeffyClient, isZeffyError, type ZeffyClient, type ZeffyClientOptions } from "./client";
import { isZeffyId } from "./ids";
import type { ZeffyCampaign } from "./schemas";
import type { ImportableTicketSale } from "./ticket-sale-import";
import { isTicketSaleUrl, type TicketSale } from "./ticket-sale-link";

/** How long the list is kept. */
export const LIST_KEPT_MS = 60_000;

/**
 * How long an editor waits for Zeffy's 429s at most: the client waits out a short Retry-After
 * (one second, for a burst), and a longer one fails at once.
 */
const LONGEST_WAIT_MS = 5_000;

/** Zeffy's 429 always says how long to wait; without it, wait out its per-minute window. */
const BUSY_WITHOUT_RETRY_AFTER_S = 60;

/** Whether the signed-in member `userId` may see the ticket sales: editors and administrators. */
export async function seesTicketSales(userId: string): Promise<boolean> {
  const roles = await getRoles(userId);
  return roles.includes("editor") || roles.includes("admin");
}

export type TicketSalesResult =
  /** Each ticket sale with its description: the picker leaves that out, the import keeps it. */
  | { status: "ok"; sales: ImportableTicketSale[] }
  /** No ZEFFY_API_KEY. */
  | { status: "not-connected" }
  /** Zeffy's rate limit: ask again in `retryAfterSeconds`. */
  | { status: "busy"; retryAfterSeconds: number }
  /** Zeffy failed, refused or answered something unexpected. The log says what. */
  | { status: "unreachable" };

/** A campaign as the picker lists it, or null for one it leaves out. */
export function toTicketSale(campaign: ZeffyCampaign): TicketSale | null {
  if (campaign.type !== "ticketing" || isMembershipCategory(campaign.category)) return null;
  if (campaign.is_archived || campaign.deleted_at !== null) return null;
  if (!campaign.url || !isTicketSaleUrl(campaign.url) || !isZeffyId(campaign.id)) return null;
  const occurrences = campaign.occurrences.filter((occurrence) => !occurrence.is_archived);
  const starts = occurrences.length
    ? occurrences.map((occurrence) => occurrence.start)
    : campaign.start_date === null
      ? []
      : [campaign.start_date];
  return {
    id: campaign.id,
    title: campaign.title,
    url: campaign.url,
    dates: starts.sort((a, b) => a - b).map((seconds) => new Date(seconds * 1000).toISOString()),
  };
}

/** A campaign as the import lists it, with its description, or null for one it leaves out. */
export function toImportableTicketSale(campaign: ZeffyCampaign): ImportableTicketSale | null {
  const sale = toTicketSale(campaign);
  return sale && { ...sale, description: campaign.description };
}

export interface TicketSales {
  /** The ticket sales, the newest campaign first. */
  list(): Promise<TicketSalesResult>;
}

export function createTicketSales(options: {
  /** The Zeffy client, or null without ZEFFY_API_KEY. */
  getClient: (options: Pick<ZeffyClientOptions, "deadline">) => ZeffyClient | null;
  /** Tests pass a clock. */
  now?: () => number;
}): TicketSales {
  const { getClient, now = Date.now } = options;
  let kept: { until: number; sales: ImportableTicketSale[] } | null = null;
  let busyUntil = 0;
  let pending: Promise<TicketSalesResult> | null = null;

  async function fetchList(): Promise<TicketSalesResult> {
    const client = getClient({ deadline: now() + LONGEST_WAIT_MS });
    if (!client) return { status: "not-connected" };
    try {
      const campaigns = await client.listCampaigns();
      const sales = [...campaigns]
        .sort((a, b) => b.created - a.created)
        .flatMap((campaign) => toImportableTicketSale(campaign) ?? []);
      kept = { until: now() + LIST_KEPT_MS, sales };
      return { status: "ok", sales };
    } catch (error) {
      if (isZeffyError(error) && error.status === 429) {
        const retryAfterSeconds = error.retryAfterSeconds ?? BUSY_WITHOUT_RETRY_AFTER_S;
        busyUntil = now() + retryAfterSeconds * 1000;
        return { status: "busy", retryAfterSeconds };
      }
      // The client's errors name the request, Zeffy's status and code, never the key.
      console.error("Listing Zeffy's ticketing campaigns failed:", error);
      return { status: "unreachable" };
    }
  }

  return {
    list() {
      const time = now();
      if (kept && time < kept.until) return Promise.resolve({ status: "ok", sales: kept.sales });
      if (time < busyUntil) {
        return Promise.resolve({
          status: "busy",
          retryAfterSeconds: Math.ceil((busyUntil - time) / 1000),
        });
      }
      pending ??= fetchList().finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}

/** The ticket sales from this environment's Zeffy account (ZEFFY_API_KEY). */
export const ticketSales = createTicketSales({ getClient: (options) => getZeffyClient(options) });
