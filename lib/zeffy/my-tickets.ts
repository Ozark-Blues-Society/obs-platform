// My tickets on My Account (backlog Z-5, decision 0007): what the signed-in member bought on the
// Society's Zeffy ticket sales. A Zeffy payment names the buyer's contact, not a member, so the
// member's contact is found by the address they sign in with (GET /contacts?email=), and then its
// payments are listed (GET /payments?contact=). The address comes from the session, never from the
// request, so nobody can ask for someone else's tickets.
//
// Only the member's own contact counts. Zeffy's email filter also matches a contact's secondary
// addresses, which its API doesn't show, and a secondary address can be on someone else's contact
// (a household's, or a duplicate Zeffy merged into another). So a contact counts only when its own
// address is the member's (ownContactIds), and a payment only when one of those contacts is its
// buyer. Whatever else Zeffy answers is dropped.
//
// A ticket purchase is a payment on a ticket sale (campaign_type "ticketing") that isn't the
// membership form, which Zeffy keeps as a ticketing campaign too (its campaign_category starts with
// "membership": lib/zeffy/campaign-category.ts). It went through or is pending, and it has at least
// one ticket. My Account shows its ticket sale's title, the day it was bought, its tickets by rate
// ("2 × General admission"), a refund, and Zeffy's receipt when there is one. Nothing else from the
// payment: not the attendees' answers, the buyer's address or the card.
//
// Zeffy allows 100 requests a minute per organization, shared with the webhook, the nightly
// reconciliation, the Studio's picker and the ticket prices. So each server instance keeps a
// member's tickets for TICKETS_KEPT_MS, and asks about a member once at a time. They're one
// member's, so they stay out of the shared cache. Without ZEFFY_API_KEY there's nothing to show,
// and when Zeffy fails, My Account says the tickets can't be shown right now.
import "server-only";
import { z } from "zod";
import { requireUser } from "@/lib/auth/user";
import { ACCOUNT_PATH } from "@/lib/site/navigation";
import { isMembershipCategory } from "./campaign-category";
import type { ZeffyClient, ZeffyClientOptions } from "./client";
import { getZeffyReadClient } from "./read-client";
import type { ZeffyContact } from "./schemas";

/** A ticket purchase, as My Account lists it. */
export type MyTicket = {
  /** Zeffy's payment id. */
  id: string;
  /** The ticket sale's title on Zeffy, such as "Winter Blues Weekend". */
  title: string;
  /** When it was bought, as an ISO 8601 instant. */
  boughtAt: string;
  /** The tickets by rate, in Zeffy's order: [{ title: "General admission", quantity: 2 }]. */
  tickets: { title: string; quantity: number }[];
  /** Zeffy hasn't confirmed the payment yet. */
  pending: boolean;
  /** Refunded in part or in full, or null. */
  refund: "partial" | "full" | null;
  /** Zeffy's receipt (an https address), or null when there's none. */
  receiptUrl: string | null;
};

/** How long each server instance keeps a member's tickets. */
export const TICKETS_KEPT_MS = 60_000;
/** How long a member's request waits for Zeffy, its 429s included, at most. */
const LONGEST_WAIT_MS = 5_000;

/** A purchase whose ticket sale has no title on Zeffy. */
export const UNTITLED_SALE = "Tickets on Zeffy";
/** A ticket whose rate has no name on Zeffy. */
export const UNNAMED_TICKET = "Ticket";

/**
 * The fields of a Zeffy payment (lib/zeffy/schemas.ts's paymentSchema) that My tickets reads, read
 * leniently, as M-5 reads membership payments: a value Zeffy adds to one of its lists later, such as
 * a new question type, doesn't hide a purchase. The fields themselves must be there. The rest of the
 * payment is dropped.
 */
const ticketPaymentSchema = z.object({
  id: z.string().min(1),
  /** Unix seconds. */
  created: z.number(),
  status: z.string(),
  /** none, partial or full. */
  refund_status: z.string(),
  /** The campaign's title. */
  description: z.string().nullable(),
  /** The buyer's contact id. */
  contact: z.string().nullable(),
  campaign_type: z.string(),
  campaign_category: z.string(),
  items: z.array(
    z.object({
      type: z.string(),
      rate_title: z.string().nullable(),
      parent_rate_title: z.string().nullable(),
    }),
  ),
  receipt_url: z.string().nullable(),
});

export type TicketPayment = z.infer<typeof ticketPaymentSchema>;

/** Two addresses are the same whatever their case: Zeffy's filter is exact, an address isn't. */
const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The ids of the member's own contacts among those Zeffy found for their address `email`: the ones
 * whose own address it is. A contact Zeffy found by a secondary address isn't theirs.
 */
export function ownContactIds(
  contacts: readonly Pick<ZeffyContact, "id" | "email">[],
  email: string,
): Set<string> {
  const own = contacts.filter(
    (contact) => contact.email !== null && sameAddress(contact.email, email),
  );
  return new Set(own.map((contact) => contact.id));
}

/** A ticket's name: its rate's, after the product's for a variant ("T-shirt (Large)"). */
function ticketTitle(item: TicketPayment["items"][number]): string {
  const rate = item.rate_title?.trim();
  const product = item.parent_rate_title?.trim();
  if (product) return rate ? `${product} (${rate})` : product;
  return rate || UNNAMED_TICKET;
}

/** The tickets among a payment's items, counted by name in the order they first come. */
function countTickets(items: TicketPayment["items"]): MyTicket["tickets"] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.type !== "ticket") continue;
    const title = ticketTitle(item);
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  return [...counts].map(([title, quantity]) => ({ title, quantity }));
}

/** Zeffy's receipt address, if it's an https one. */
function receiptUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** A Unix time in seconds as an ISO 8601 instant, or null if it isn't one. */
function instant(seconds: number): string | null {
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * What a payment shows on My tickets, or null when it isn't a ticket purchase to list: not on a
 * ticket sale, on the membership form, failed (or a status Zeffy may add later), or without tickets.
 */
export function toMyTicket(payment: TicketPayment): MyTicket | null {
  if (payment.campaign_type !== "ticketing" || isMembershipCategory(payment.campaign_category)) {
    return null;
  }
  if (payment.status !== "succeeded" && payment.status !== "pending") return null;
  const tickets = countTickets(payment.items);
  const boughtAt = instant(payment.created);
  if (tickets.length === 0 || !boughtAt) return null;
  const refund = payment.refund_status;
  return {
    id: payment.id,
    title: payment.description?.trim() || UNTITLED_SALE,
    boughtAt,
    tickets,
    pending: payment.status === "pending",
    refund: refund === "partial" || refund === "full" ? refund : null,
    receiptUrl: receiptUrl(payment.receipt_url),
  };
}

/**
 * The member's ticket purchases among the payments Zeffy listed, newest first: only the ones a
 * contact in `contactIds` (ownContactIds) bought. `unreadable` names each payment that lacked a
 * field My tickets reads, and which fields, never their values.
 */
export function myTicketsFrom(
  records: readonly unknown[],
  contactIds: ReadonlySet<string>,
): { tickets: MyTicket[]; unreadable: string[] } {
  const tickets: MyTicket[] = [];
  const unreadable: string[] = [];
  for (const record of records) {
    const parsed = ticketPaymentSchema.safeParse(record);
    if (!parsed.success) {
      const id = (record as { id?: unknown } | null)?.id;
      const fields = parsed.error.issues
        .slice(0, 3)
        .map((issue) => issue.path.join(".") || "the payment");
      const which = typeof id === "string" && id !== "" ? id.slice(0, 64) : "a payment";
      unreadable.push(`${which}: ${fields.join(", ")}`);
      continue;
    }
    const payment = parsed.data;
    if (payment.contact === null || !contactIds.has(payment.contact)) continue;
    const ticket = toMyTicket(payment);
    if (ticket) tickets.push(ticket);
  }
  tickets.sort((a, b) => b.boughtAt.localeCompare(a.boughtAt) || a.id.localeCompare(b.id));
  return { tickets, unreadable };
}

export type MyTicketsResult =
  /** The member's purchases, newest first: none when they've bought no tickets with their address. */
  | { status: "ok"; tickets: MyTicket[] }
  /** No ZEFFY_API_KEY: My Account leaves the section out. */
  | { status: "not-connected" }
  /** Zeffy failed, refused, was too slow or answered something unexpected. The log says what. */
  | { status: "failed" };

/** The member whose tickets to list: from the session, never from the request. */
export type TicketBuyer = { id: string; email: string };

export interface MyTickets {
  /** The ticket purchases of `member`, who must be the signed-in member. Never throws. */
  get(member: TicketBuyer): Promise<MyTicketsResult>;
}

export function createMyTickets(options: {
  /** The Zeffy client, or null without ZEFFY_API_KEY. */
  getClient: (options: Pick<ZeffyClientOptions, "deadline">) => ZeffyClient | null;
  /** Tests pass a clock. */
  now?: () => number;
}): MyTickets {
  const { getClient, now = Date.now } = options;
  const kept = new Map<string, { until: number; result: Promise<MyTicketsResult> }>();

  async function ask(member: TicketBuyer): Promise<MyTicketsResult> {
    try {
      const client = getClient({ deadline: now() + LONGEST_WAIT_MS });
      if (!client) return { status: "not-connected" };
      const contacts = await client.listContacts({ email: member.email });
      const contactIds = ownContactIds(contacts, member.email);
      const records: unknown[] = [];
      for (const contact of contactIds) {
        records.push(...(await client.listPaymentRecords({ contact })));
      }
      const { tickets, unreadable } = myTicketsFrom(records, contactIds);
      if (unreadable.length > 0) {
        console.error(
          `Some of member ${member.id}'s Zeffy payments couldn't be read for My tickets:`,
          unreadable,
        );
      }
      return { status: "ok", tickets };
    } catch (error) {
      // The client's errors name the request, Zeffy's status and code: never the address or key.
      console.error(`Loading member ${member.id}'s tickets from Zeffy failed:`, error);
      return { status: "failed" };
    }
  }

  return {
    get(member) {
      const time = now();
      for (const [key, entry] of kept) {
        if (time >= entry.until) kept.delete(key);
      }
      // Kept per member and address, so an answer never serves another member, or the same
      // member after a change of address.
      const key = JSON.stringify([member.id, member.email.trim().toLowerCase()]);
      let entry = kept.get(key);
      if (!entry) {
        entry = { until: time + TICKETS_KEPT_MS, result: ask(member) };
        kept.set(key, entry);
      }
      return entry.result;
    },
  };
}

// This environment's Zeffy client, or the end-to-end tests' stand-in (lib/zeffy/read-client.ts).
const myTickets = createMyTickets({ getClient: getZeffyReadClient });

/**
 * The signed-in member's ticket purchases on Zeffy: see the top of this file. The session decides
 * whose, so no caller can ask for anyone else's; a visitor is sent to sign in. It reads the
 * session, so call it inside a <Suspense> boundary. Never throws for Zeffy's sake.
 */
export async function loadMyTickets(): Promise<MyTicketsResult> {
  const user = await requireUser(ACCOUNT_PATH);
  if (!user.email) return { status: "ok", tickets: [] };
  return myTickets.get({ id: user.id, email: user.email });
}
