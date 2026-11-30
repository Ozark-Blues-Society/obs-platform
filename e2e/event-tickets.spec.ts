import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { MEMBERS_ONLY_MARKER } from "./fixtures/sanity-content.mts";
import { EVENTS, TICKET_SALES } from "./fixtures/sanity-events.mts";
import { FAILING_CAMPAIGN_ID, ZEFFY_CAMPAIGNS } from "./fixtures/zeffy-campaigns.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { campaignRequests } from "./support/zeffy";

// Buy tickets and the ticket prices on event pages (backlog Z-3), for events from the e2e stand-in
// for Sanity (e2e/fixtures/sanity-events.mts) that link Zeffy ticket sales. The prices come from
// the stand-in for Zeffy's API (e2e/support/zeffy-stand-in.mts), never Zeffy: the browser is kept
// off every other host, and a ticket sale's page is answered with a stand-in page. Every test runs
// on a desktop and on a 390px phone.

/** An active Individual member, who sees every members-only event (scripts/fixtures/members.mts). */
const MEMBER = "shannon.oneal@example.com";

const eventUrl = (slug: string) => `/events/${slug}`;
const details = (page: Page) => page.getByRole("region", { name: "Event details" });
const buyTickets = (page: Page) =>
  details(page).getByRole("link", { name: "Buy tickets (opens Zeffy)" });
/** The Tickets row: the prices from Zeffy. */
const ticketPrices = (page: Page) => details(page).getByRole("term").filter({ hasText: "Tickets" });

/**
 * Refuses every request the browser would send off this machine, and answers the ticket sales'
 * pages with a stand-in page. Returns the requests that were on their way to Zeffy.
 */
async function keepOffline(page: Page): Promise<string[]> {
  const toZeffy: string[] = [];
  const ticketSales: string[] = Object.values(TICKET_SALES).map((sale) => sale.url);
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    async (route) => {
      const url = route.request().url();
      if (/(^|\.)zeffy\.com$/.test(new URL(url).hostname)) toZeffy.push(url);
      if (ticketSales.includes(url)) {
        await route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Zeffy stand-in</title><h1>Zeffy stand-in</h1>",
        });
      } else {
        await route.abort();
      }
    },
  );
  return toZeffy;
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

/** The page's HTML and the RSC payload a client-side navigation fetches, as `request` sees them. */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

test("a visitor sees the ticket prices from Zeffy, never availability, and Buy tickets opens Zeffy", async ({
  page,
  request,
}) => {
  const toZeffy = await keepOffline(page);
  const { id } = ZEFFY_CAMPAIGNS.concert;
  const before = (await campaignRequests(request, id)).length;

  await page.goto(eventUrl(EVENTS.concert.slug));
  await expect(ticketPrices(page)).toBeVisible();
  const prices = details(page)
    .getByRole("definition")
    .filter({ has: page.getByRole("list") });
  await expect(prices.getByRole("listitem")).toHaveText([
    "General admission $20",
    "VIP $45Front tables",
  ]);
  // The editor's price line stays.
  await expect(details(page)).toContainText("$15 · Members $10");
  // VIP's 40 seats are its capacity, not the tickets left.
  await expect(details(page)).not.toContainText("40");
  await expect(details(page)).not.toContainText(/seat|left|available|sold out/i);
  await expect(details(page)).toContainText(
    "Tickets are sold on Zeffy, the service that takes our payments.",
  );
  await expect(buyTickets(page)).toHaveAttribute("href", TICKET_SALES.concert.url);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);

  // Cached: a second view doesn't ask Zeffy again. The server asked the stand-in at most once for
  // both, with the stand-in's key (it answers nothing without), and the browser asked nobody.
  await page.reload();
  await expect(ticketPrices(page)).toBeVisible();
  const asked = await campaignRequests(request, id);
  expect(asked.length - before).toBeLessThanOrEqual(1);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((each) => each.method === "GET" && each.authorized)).toBe(true);
  expect(toZeffy).toEqual([]);

  await buyTickets(page).click();
  await expect(page.getByRole("heading", { name: "Zeffy stand-in" })).toBeVisible();
  expect(page.url()).toBe(TICKET_SALES.concert.url);
  expect(toZeffy).toEqual([TICKET_SALES.concert.url]);
});

test("when Zeffy fails, Buy tickets still links and the prices are left out", async ({
  page,
  request,
}) => {
  await keepOffline(page);
  const response = await page.goto(eventUrl(EVENTS.jam.slug));
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: EVENTS.jam.title })).toBeVisible();
  await expect(buyTickets(page)).toHaveAttribute("href", TICKET_SALES.jam.url);
  await expect(details(page)).toContainText("Free");
  await expect(ticketPrices(page)).toHaveCount(0);
  // The page asked, and Zeffy (the stand-in) answered 500.
  expect((await campaignRequests(request, FAILING_CAMPAIGN_ID)).length).toBeGreaterThan(0);
});

test("an event that's over offers no tickets", async ({ page }) => {
  await keepOffline(page);
  await page.goto(eventUrl(EVENTS.past.slug));
  await expect(details(page)).toContainText("This event is over.");
  await expect(details(page).getByRole("link", { name: /Buy tickets/ })).toHaveCount(0);
  await expect(ticketPrices(page)).toHaveCount(0);
});

test("a members-only event's ticket sale goes to members only, like its place", async ({
  page,
  request,
}) => {
  await keepOffline(page);
  const path = eventUrl(EVENTS.social.slug);
  await page.goto(path);
  await expect(details(page)).toContainText("Location visible to members");
  await expect(details(page).getByRole("link", { name: /Buy tickets/ })).toHaveCount(0);
  await expect(ticketPrices(page)).toHaveCount(0);
  const sent = await everythingSent(request, path);
  expect(sent).not.toContain(TICKET_SALES.social.url);
  expect(sent).not.toContain(MEMBERS_ONLY_MARKER);

  await signIn(page, MEMBER);
  await page.goto(path);
  await expect(buyTickets(page)).toHaveAttribute("href", TICKET_SALES.social.url);
  await expect(details(page).getByRole("listitem")).toHaveText([
    `Members' ticket ${MEMBERS_ONLY_MARKER} $5`,
  ]);
});
