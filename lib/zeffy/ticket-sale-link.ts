// An event's ticket sale on Zeffy (backlog Z-1, decision 0007): what the Content Studio's picker
// gets from GET /api/zeffy/campaigns (app/api/zeffy/campaigns/route.ts), the checks that route and
// the event's Zeffy ticket sale field (sanity/schemas/objects/zeffy-campaign.ts) share, and what the
// event page makes of the field (Z-3). No server code: the Studio runs this in the browser.
import { formatSocietyDate } from "@/lib/society-time";
import { isZeffyId } from "./ids";

/** Where the Studio's picker gets the list. */
export const TICKET_SALES_PATH = "/api/zeffy/campaigns";

/** Ticket sales per page of the picker's list. */
export const TICKET_SALES_PAGE_SIZE = 10;

/** One of the Society's ticket sales: a ticketing campaign on Zeffy, as the picker lists it. */
export type TicketSale = {
  /** The campaign's id on Zeffy. */
  id: string;
  title: string;
  /** The campaign's public page on Zeffy, where people buy tickets. Always https. */
  url: string;
  /** When each of its dates starts, earliest first, as ISO 8601 instants. Empty if Zeffy has none. */
  dates: string[];
};

/** A page of the list: the route's answer when it has one (200). */
export type TicketSalesPage = {
  sales: TicketSale[];
  /** 1 for the first page. A page past the end gives the last page. */
  page: number;
  pageCount: number;
  /** How many ticket sales there are, on every page. */
  total: number;
};

/**
 * Why the route has no list for the editor:
 * - sign-in (401): not signed in to the website;
 * - not-editor (403): signed in without the Editor or Administrator role;
 * - bad-request (400): a page that isn't a number from 1 up;
 * - not-connected (503): the website has no Zeffy API key;
 * - unreachable (503): Zeffy didn't answer, or refused;
 * - busy (503): Zeffy's rate limit; the answer says when to try again (Retry-After).
 */
export type TicketSalesProblem =
  "sign-in" | "not-editor" | "bad-request" | "not-connected" | "unreachable" | "busy";

/** The route's answer when it has no list. */
export type TicketSalesError = {
  problem: TicketSalesProblem;
  /** For busy: how many seconds until Zeffy takes requests again. */
  retryAfterSeconds?: number;
};

/** Whether `url` can be a ticket sale's link: a full https web address, nothing else around it. */
export function isTicketSaleUrl(url: string): boolean {
  if (url !== url.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname.includes(".") &&
    parsed.username === "" &&
    parsed.password === ""
  );
}

/** Whether `url` is on Zeffy's own website, zeffy.com, where every ticket sale's page is. */
export function isOnZeffy(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname === "zeffy.com" || hostname.endsWith(".zeffy.com");
  } catch {
    return false;
  }
}

/** An event's ticket sale, as its page offers it (backlog Z-3). */
export type EventTicketSale = {
  /** Where Buy tickets goes: the ticket sale's page on zeffy.com. */
  url: string;
  /** The Zeffy campaign its prices come from, or null for a pasted address, which has no code. */
  campaignId: string | null;
};

/**
 * The ticket sale the event page offers for an event's Zeffy ticket sale field, `{ url,
 * campaignId }`, or null when there's none to offer. Buy tickets says it opens Zeffy, so it goes
 * only to an https page on zeffy.com: the Studio warns an editor who saves any other address.
 */
export function eventTicketSale(url: unknown, campaignId: unknown): EventTicketSale | null {
  if (typeof url !== "string" || !isTicketSaleUrl(url) || !isOnZeffy(url)) return null;
  return { url, campaignId: isZeffyId(campaignId) ? campaignId : null };
}

/** How many dates the picker writes out before it says how many more there are. */
const DATES_SHOWN = 3;

/**
 * A ticket sale's dates for the picker, in Central Time: "Jan 15, 2027 · Jan 16, 2027". Two
 * showings on the same day count once.
 */
export function ticketSaleDatesText(dates: string[]): string {
  const days = [...new Set(dates.map((date) => formatSocietyDate(date)))];
  if (days.length === 0) return "No dates on Zeffy";
  const shown = days.slice(0, DATES_SHOWN).join(" · ");
  const more = days.length - DATES_SHOWN;
  return more > 0 ? `${shown} and ${more} more ${more === 1 ? "date" : "dates"}` : shown;
}
