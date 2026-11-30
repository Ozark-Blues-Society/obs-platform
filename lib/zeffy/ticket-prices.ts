// The ticket prices on an event page (backlog Z-3, decision 0007): the rates of the Zeffy ticket sale
// the event links to (sanity/schemas/objects/zeffy-campaign.ts), listed beside Buy tickets. Zeffy
// gives a campaign's rates only one campaign at a time (GET /campaigns/{id}), in the order its form
// shows them, without hidden or archived ones.
//
// A rate shows its name, its price ("$20", "Free", "Pay what you can, from $10"), Zeffy's note on
// it, whether it's an add-on and, for an early-bird price, until when it's sold. Never `seats`: that
// is the capacity, not the tickets left, so it would read as availability.
//
// Zeffy allows 100 requests a minute per organization, shared with the webhook, the nightly
// reconciliation and the Studio's picker, so the prices are cached (decision 0008):
// loadTicketPrices() is a "use cache" function, revalidated every PRICES_REVALIDATE_S, and a failure
// is asked again after a minute. Draft mode (the Studio's previews) runs cached functions on every
// request, and the Presentation tool refreshes its preview on every edit, so each server instance
// also keeps each answer for PRICES_KEPT_MS itself, and asks about a campaign once at a time.
//
// Without ZEFFY_API_KEY, or when Zeffy fails or is slow, the page shows no prices. Its Buy tickets
// needs only the event's link, so it stays.
import "server-only";
import { cacheLife } from "next/cache";
import { serverEnv } from "@/lib/env/server";
import {
  createZeffyClient,
  getZeffyClient,
  type ZeffyClient,
  type ZeffyClientOptions,
} from "./client";
import type { ZeffyCampaign, ZeffyRate } from "./schemas";
import { standInApiUrl, ZEFFY_STAND_IN_KEY } from "./stand-in";

/** A rate of a ticket sale, as the event page lists it. */
export type TicketPrice = {
  /** The rate's id on Zeffy. */
  id: string;
  /** Its name on Zeffy's form, such as "General admission". */
  title: string;
  /** What it costs: "$20", "$12.50", "Free", "Pay what you can" or "Pay what you can, from $10". */
  price: string;
  /** Zeffy's note on it, such as "Includes one drink". */
  description: string | null;
  /** An add-on, which Zeffy sells only with at least one ticket. */
  addOn: boolean;
  /** When Zeffy stops selling it (an early-bird price), as an ISO 8601 instant. */
  closesAt: string | null;
};

/** How often the cached prices are fetched again, in seconds, while people view the page. */
export const PRICES_REVALIDATE_S = 300;
/** How long cached prices are kept, in seconds, when nobody views the page. */
const PRICES_EXPIRE_S = 3600;
/** How long each server instance keeps an answer itself. */
export const PRICES_KEPT_MS = 60_000;
/** How long a visitor's request waits out Zeffy's 429s at most. */
const LONGEST_WAIT_MS = 5_000;

/**
 * An amount in cents as the page writes it, in the rate's currency: "$20", or "$12.50" with cents.
 * Null for a negative amount or a currency code Intl doesn't take.
 */
export function formatAmount(cents: number, currency: string): string | null {
  if (!Number.isFinite(cents) || cents < 0) return null;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(cents / 100);
  } catch {
    return null;
  }
}

/** What a rate costs, or null if it can't be written out. */
function ratePrice(rate: ZeffyRate): string | null {
  if (rate.is_pay_what_you_can) {
    // The buyer chooses the amount, from the minimum if there is one.
    const minimum = rate.pay_what_you_can_minimum_amount;
    if (!minimum) return "Pay what you can";
    const amount = formatAmount(minimum, rate.currency);
    return amount && `Pay what you can, from ${amount}`;
  }
  return rate.amount === 0 ? "Free" : formatAmount(rate.amount, rate.currency);
}

/** A Unix time in seconds as an ISO 8601 instant, or null if it isn't one. */
function instant(seconds: number | null): string | null {
  if (seconds === null) return null;
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * A campaign's prices, in Zeffy's order. None for a deleted or archived campaign, which sells
 * nothing; a rate without a name or a price that can be written out is left out.
 */
export function toTicketPrices(campaign: ZeffyCampaign): TicketPrice[] {
  if (campaign.deleted_at !== null || campaign.is_archived) return [];
  return (campaign.rates ?? []).flatMap((rate) => {
    const title = rate.title.trim();
    const price = ratePrice(rate);
    if (!title || !price) return [];
    return [
      {
        id: rate.id,
        title,
        price,
        description: rate.description?.trim() || null,
        addOn: rate.is_add_on,
        closesAt: instant(rate.early_bird_close_date),
      },
    ];
  });
}

/** The prices still sold at `now`: an early-bird price is gone once its closing time has passed. */
export function onSale(prices: readonly TicketPrice[], now: Date): TicketPrice[] {
  return prices.filter(
    (price) => price.closesAt === null || now.getTime() <= Date.parse(price.closesAt),
  );
}

export type TicketPricesResult =
  /** The prices: none for a campaign Zeffy doesn't have, or one without rates. */
  | { status: "ok"; prices: TicketPrice[] }
  /** No ZEFFY_API_KEY. */
  | { status: "not-connected" }
  /** Zeffy failed, refused, was too slow or answered something unexpected. The log says what. */
  | { status: "failed" };

export interface TicketPrices {
  /** The prices of the Zeffy campaign `campaignId` (a Zeffy id). Never throws. */
  get(campaignId: string): Promise<TicketPricesResult>;
}

export function createTicketPrices(options: {
  /** The Zeffy client, or null without ZEFFY_API_KEY. */
  getClient: (options: Pick<ZeffyClientOptions, "deadline">) => ZeffyClient | null;
  /** Tests pass a clock. */
  now?: () => number;
}): TicketPrices {
  const { getClient, now = Date.now } = options;
  const kept = new Map<string, { until: number; result: Promise<TicketPricesResult> }>();

  async function ask(campaignId: string): Promise<TicketPricesResult> {
    try {
      const client = getClient({ deadline: now() + LONGEST_WAIT_MS });
      if (!client) return { status: "not-connected" };
      const campaign = await client.getCampaign(campaignId);
      return { status: "ok", prices: campaign ? toTicketPrices(campaign) : [] };
    } catch (error) {
      // The client's errors name the request, Zeffy's status and code, never the key.
      console.error("Loading a Zeffy ticket sale's prices failed:", error);
      return { status: "failed" };
    }
  }

  return {
    get(campaignId) {
      const time = now();
      for (const [id, entry] of kept) {
        if (time >= entry.until) kept.delete(id);
      }
      let entry = kept.get(campaignId);
      if (!entry) {
        entry = { until: time + PRICES_KEPT_MS, result: ask(campaignId) };
        kept.set(campaignId, entry);
      }
      return entry.result;
    },
  };
}

/**
 * This environment's Zeffy client (ZEFFY_API_KEY), or in the end-to-end tests their stand-in's
 * (ZEFFY_API_URL_STAND_IN, lib/zeffy/stand-in.ts), which wins, so the tests never reach Zeffy.
 */
function ticketPricesClient(options: Pick<ZeffyClientOptions, "deadline">): ZeffyClient | null {
  const { ZEFFY_API_URL_STAND_IN: standIn } = serverEnv("ZEFFY_API_URL_STAND_IN");
  if (standIn) {
    return createZeffyClient({
      ...options,
      apiKey: ZEFFY_STAND_IN_KEY,
      apiUrl: standInApiUrl(standIn),
    });
  }
  return getZeffyClient(options);
}

const ticketPrices = createTicketPrices({ getClient: ticketPricesClient });

/**
 * The prices of the Zeffy ticket sale `campaignId` (a Zeffy id), for its event's page, cached
 * across requests: see the top of this file. None without ZEFFY_API_KEY or when Zeffy fails. Some
 * may be early-bird prices whose time has passed since: show onSale(prices, now).
 */
export async function loadTicketPrices(campaignId: string): Promise<TicketPrice[]> {
  "use cache";
  const result = await ticketPrices.get(campaignId);
  if (result.status === "failed") {
    // Asked again after a minute or so.
    cacheLife("minutes");
    return [];
  }
  cacheLife({ revalidate: PRICES_REVALIDATE_S, expire: PRICES_EXPIRE_S });
  return result.status === "ok" ? result.prices : [];
}
