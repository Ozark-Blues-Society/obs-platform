import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { TestInfo } from "@playwright/test";
import {
  donationPayment,
  donorContact,
  recurringMembershipPayment,
  ticketPayment,
} from "../lib/zeffy/fixtures";
import type { ZeffyContact, ZeffyPayment } from "../lib/zeffy/schemas";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";
import { failZeffyContactLookups, holdZeffyContact, standInRequests } from "./support/zeffy";

// My tickets on My Account (backlog Z-5), against the local Supabase stack and the e2e stand-in for
// Zeffy's API (e2e/support/zeffy-stand-in.mts), which each test gives the Zeffy contacts and
// payments it needs. Zeffy has no test mode: nothing here reaches it.
//
// Each test makes the members it needs and deletes them afterwards. Their addresses carry the
// browser project's name, so the desktop and phone runs never share a member, and a random part,
// so the contacts the stand-in keeps for the whole run never match another test's members.

const ADDRESS_PREFIX = "my-tickets.";
const PASSWORD = "my-tickets-e2e-only";

type TestMember = { id: string; email: string };

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Deletes the members whose address starts with `prefix`, with their profiles. */
async function deleteMembers(admin: SupabaseClient, prefix: string) {
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/**
 * Runs `body` with a new member for each of `names`, and deletes them afterwards, with any an
 * earlier run of the same test left behind. My tickets doesn't depend on a membership, so they have
 * none.
 */
async function withMembers<Name extends string>(
  testInfo: TestInfo,
  testName: string,
  names: Name[],
  body: (members: Record<Name, TestMember>) => Promise<void>,
) {
  const admin = adminClient();
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${testName}.`;
  await deleteMembers(admin, prefix);
  try {
    const members = {} as Record<Name, TestMember>;
    for (const name of names) {
      const email = `${prefix}${name}.${randomBytes(4).toString("hex")}@example.com`;
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: PASSWORD,
        email_confirm: true,
      });
      expect(error).toBeNull();
      members[name] = { id: data.user!.id, email };
    }
    await body(members);
  } finally {
    await deleteMembers(admin, prefix);
  }
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { level: 1, name: "My Account" })).toBeVisible();
}

/** Refuses every request the browser would send off this machine, and returns the ones to Zeffy. */
async function keepOffline(page: Page): Promise<string[]> {
  const toZeffy: string[] = [];
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    async (route) => {
      const url = route.request().url();
      if (/(^|\.)zeffy\.com$/.test(new URL(url).hostname)) toZeffy.push(url);
      await route.abort();
    },
  );
  return toZeffy;
}

/**
 * Everything the server sends for a page: its HTML, and the RSC payload a client-side navigation
 * fetches. `request` carries the cookies of whoever is asking.
 */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

async function expectNoSidewaysScrolling(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
}

// --- Zeffy's data, as the stand-in holds it ----------------------------------------------------

/** 7 PM on November 20, 2026, Central Time. */
const NOV_20 = Date.parse("2026-11-21T01:00:00Z") / 1000;
const DAY = 24 * 60 * 60;

/** "Nov 20, 2026": the day a Unix time falls on in the Society's time zone, as the card writes it. */
const shortDate = (seconds: number) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Chicago",
  }).format(new Date(seconds * 1000));

/** The member's contact on Zeffy, found by their address. */
function contactFor(member: TestMember): ZeffyContact {
  return { ...donorContact, id: randomUUID(), email: member.email };
}

/** Ticket items: so many of each rate. */
function tickets(...counts: [title: string, quantity: number][]): ZeffyPayment["items"] {
  return counts.flatMap(([title, quantity]) =>
    Array.from({ length: quantity }, () => ({
      ...ticketPayment.items[0],
      id: randomUUID(),
      rate_title: title,
    })),
  );
}

/** A payment by `contact`, like the fixtures' concert tickets, with changes. */
function paymentBy(contact: ZeffyContact, changes: Partial<ZeffyPayment>): ZeffyPayment {
  return {
    ...ticketPayment,
    id: randomUUID(),
    contact: contact.id,
    buyer: { ...ticketPayment.buyer, email: contact.email },
    ...changes,
  };
}

/** What a member bought on Zeffy: three ticket purchases, and three payments that aren't any. */
function purchasesOf(contact: ZeffyContact) {
  const shown = {
    concert: paymentBy(contact, {
      description: "E2E Winter Blues Weekend",
      created: NOV_20 + 2 * DAY,
      items: tickets(["General admission", 2], ["VIP", 1]),
      receipt_url: `https://example.com/zeffy/receipts/${randomUUID()}`,
    }),
    jam: paymentBy(contact, {
      description: "E2E Spring Jam",
      created: NOV_20 + DAY,
      status: "pending",
      items: tickets(["General admission", 1]),
      receipt_url: null,
    }),
    fest: paymentBy(contact, {
      description: "E2E Fall Fest",
      created: NOV_20,
      refund_status: "full",
      items: tickets(["Student", 4]),
      receipt_url: null,
    }),
  };
  const hidden = {
    // The membership form, which Zeffy keeps as a ticketing campaign too.
    membership: paymentBy(contact, {
      ...recurringMembershipPayment,
      id: randomUUID(),
      contact: contact.id,
      description: "E2E membership form",
    }),
    donation: paymentBy(contact, {
      ...donationPayment,
      id: randomUUID(),
      contact: contact.id,
      description: "E2E donation form",
    }),
    failed: paymentBy(contact, {
      description: "E2E failed purchase",
      status: "failed",
      created: NOV_20 + 3 * DAY,
    }),
  };
  return { shown, hidden };
}

// --- The page ------------------------------------------------------------------------------------

const myTickets = (page: Page) => page.getByRole("region", { name: "My tickets" });

/** Each purchase on the card: its ticket sale, its tags, when it was bought, and its tickets. */
async function purchasesShown(card: Locator) {
  await expect(card).toBeVisible();
  return card.evaluate((element) =>
    [...element.querySelectorAll("h3")].map((heading) => {
      const item = heading.closest("li")!;
      return {
        title: heading.textContent,
        tags: [...item.querySelectorAll(".uppercase")].map((tag) => tag.textContent),
        bought: item.querySelector("time")?.textContent ?? null,
        tickets: [...item.querySelectorAll("ul li")].map((ticket) => ticket.textContent),
      };
    }),
  );
}

test("a member sees the tickets they bought on Zeffy, newest first, and nothing else they paid for", async ({
  page,
}, testInfo) => {
  await withMembers(testInfo, "own", ["buyer"], async ({ buyer }) => {
    const contact = contactFor(buyer);
    const { shown, hidden } = purchasesOf(contact);
    await holdZeffyContact(page.request, {
      contact,
      payments: [...Object.values(hidden), ...Object.values(shown)],
    });
    const toZeffy = await keepOffline(page);

    await signIn(page, buyer.email);

    const card = myTickets(page);
    expect(await purchasesShown(card)).toEqual([
      {
        title: "E2E Winter Blues Weekend",
        tags: [],
        bought: shortDate(shown.concert.created),
        tickets: ["2 × General admission", "1 × VIP"],
      },
      {
        title: "E2E Spring Jam",
        tags: ["Payment pending"],
        bought: shortDate(shown.jam.created),
        tickets: ["1 × General admission"],
      },
      {
        title: "E2E Fall Fest",
        tags: ["Refunded"],
        bought: shortDate(shown.fest.created),
        tickets: ["4 × Student"],
      },
    ]);
    // Only the purchase with a receipt links one, in the same tab.
    const receipts = card.getByRole("link");
    await expect(receipts).toHaveCount(1);
    const receipt = card.getByRole("link", {
      name: `Zeffy receipt for E2E Winter Blues Weekend, bought ${shortDate(shown.concert.created)}`,
    });
    await expect(receipt).toHaveAttribute("href", shown.concert.receipt_url!);
    await expect(receipt).not.toHaveAttribute("target");
    await expectNoSidewaysScrolling(page);

    // Nothing of the other payments reaches the page, nor anything else in a payment.
    const sent = await everythingSent(page.request, "/account");
    for (const payment of Object.values(hidden)) {
      expect(sent).not.toContain(payment.description);
      expect(sent).not.toContain(payment.id);
    }
    expect(sent).not.toContain(ticketPayment.buyer.address!.line1);

    // The server asked the stand-in, with its key, for the member's own contact and its payments;
    // the browser never asked Zeffy anything.
    const asked = (await standInRequests(page.request)).filter(
      (each) => each.query.email === buyer.email || each.query.contact === contact.id,
    );
    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(asked.every((each) => each.method === "GET" && each.authorized)).toBe(true);
    expect(new Set(asked.map((each) => each.path))).toEqual(
      new Set(["/api/v1/contacts", "/api/v1/payments"]),
    );
    expect(toZeffy).toEqual([]);
  });
});

test("a second member never sees the first member's tickets, even when Zeffy has their address on the first member's contact", async ({
  page,
}, testInfo) => {
  await withMembers(testInfo, "other", ["buyer", "other"], async ({ buyer, other }) => {
    // Zeffy keeps the second member's address as a secondary one on the first member's contact,
    // as for a household's shared contact: a look-up by it finds the first member's contact.
    const contact = contactFor(buyer);
    const { shown } = purchasesOf(contact);
    await holdZeffyContact(page.request, {
      contact,
      secondaryEmails: [other.email],
      payments: Object.values(shown),
    });
    await keepOffline(page);

    // The first member sees their tickets.
    await signIn(page, buyer.email);
    await expect(
      myTickets(page).getByRole("heading", { name: "E2E Winter Blues Weekend" }),
    ).toBeVisible();
    const before = (await standInRequests(page.request)).length;

    // The second member, in the same browser, sees none of them.
    await page.context().clearCookies();
    await signIn(page, other.email);
    await expect(myTickets(page)).toContainText("You haven’t bought any tickets on Zeffy yet.");
    await expect(myTickets(page).getByRole("listitem")).toHaveCount(0);

    const sent = await everythingSent(page.request, "/account");
    for (const payment of Object.values(shown)) {
      expect(sent).not.toContain(payment.description);
      expect(sent).not.toContain(payment.id);
    }
    expect(sent).not.toContain(shown.concert.receipt_url);
    expect(sent).not.toContain(buyer.email);

    // The second member's page looked up their own address, and never the first member's
    // contact's payments.
    const asked = (await standInRequests(page.request)).slice(before);
    expect(asked.some((each) => each.query.email === other.email)).toBe(true);
    expect(asked.filter((each) => each.query.email === buyer.email)).toEqual([]);
    expect(asked.filter((each) => each.query.contact === contact.id)).toEqual([]);
  });
});

test("My tickets says when Zeffy can't be asked, and the rest of My Account still works", async ({
  page,
}, testInfo) => {
  await withMembers(testInfo, "failing", ["member"], async ({ member }) => {
    await failZeffyContactLookups(page.request, member.email);
    await keepOffline(page);

    await signIn(page, member.email);

    await expect(myTickets(page).getByRole("alert")).toHaveText(
      "Your tickets can't be shown right now. Please try again in a few minutes.",
    );
    await expect(page.getByRole("region", { name: "Your details" })).toBeVisible();
    await expect(page.getByRole("region", { name: "My listings" })).toBeVisible();
    await expectNoSidewaysScrolling(page);
  });
});
