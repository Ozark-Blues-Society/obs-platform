import { expect, test, type Page } from "@playwright/test";
import { readSchedule, occurrencesBetween } from "../lib/events/occurrences";
import {
  addMonths,
  monthName,
  monthRange,
  societyMonth,
  societyWallClock,
} from "../lib/society-time";
import { MEMBERS_ONLY_MARKER } from "./fixtures/sanity-content.mts";
import { EVENTS, SENDER, VENUES } from "./fixtures/sanity-events.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";

// The events calendar (backlog P-2): the month grid and the list, category filters, the search and
// who posted each event (decision 0041), "Coming up" and the subscribable feed, on events from the
// e2e stand-in for Sanity (e2e/fixtures/sanity-events.mts). Every test runs on a desktop and on a
// 390px phone.

/** The month an event date falls in on the Society's calendar. */
const monthOf = (instant: string) => societyMonth(new Date(instant));
/** The day of the month an event date falls on in the Society's calendar. */
const dayOf = (instant: string) => String(societyWallClock(new Date(instant)).day);

const grid = (page: Page, month: string) => page.getByRole("table", { name: monthName(month) });
/** The grid cell for a day of the month, found by its number. */
const cell = (page: Page, month: string, day: string) =>
  grid(page, month)
    .getByRole("cell")
    .filter({ has: page.getByText(day, { exact: true }) });
const comingUp = (page: Page) => page.getByRole("complementary", { name: "Coming up" });
const searchBox = (page: Page) =>
  page.getByRole("searchbox", { name: "Search events by name, venue or town" });

/** Signs in as an active member. */
async function signIn(page: Page) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill("shannon.oneal@example.com");
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}

test("the calendar opens on this month and moves to the months before and after", async ({
  page,
}) => {
  const thisMonth = societyMonth(new Date());
  await page.goto("/events");
  await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
  await expect(page).toHaveTitle(`Events in ${monthName(thisMonth)} · Ozark Blues Society`);
  await expect(page.getByRole("heading", { level: 2, name: monthName(thisMonth) })).toBeVisible();
  await expect(grid(page, thisMonth).getByRole("columnheader")).toHaveText([
    "SunSunday",
    "MonMonday",
    "TueTuesday",
    "WedWednesday",
    "ThuThursday",
    "FriFriday",
    "SatSaturday",
  ]);
  await expectNoSidewaysScroll(page);

  const next = addMonths(thisMonth, 1);
  await page.getByRole("link", { name: `Next month, ${monthName(next)}` }).click();
  await expect(page).toHaveURL(`/events?month=${next}`);
  await expect(page.getByRole("heading", { level: 2, name: monthName(next) })).toBeVisible();
  await expect(page).toHaveTitle(`Events in ${monthName(next)} · Ozark Blues Society`);

  await page.getByRole("link", { name: `Previous month, ${monthName(thisMonth)}` }).click();
  await expect(page).toHaveURL(`/events?month=${thisMonth}`);
  await expect(grid(page, thisMonth)).toBeVisible();

  // From the keyboard, focus stays on the arrow, and the status line names the new month.
  await page.getByRole("link", { name: `Next month, ${monthName(next)}` }).press("Enter");
  await expect(page).toHaveURL(`/events?month=${next}`);
  await expect(
    page.getByRole("link", { name: `Next month, ${monthName(addMonths(next, 1))}` }),
  ).toBeFocused();
  await expect(page.getByRole("main").getByRole("status")).toContainText(` in ${monthName(next)}`);
});

test("the month grid puts each date on its day, a repeating event on every one", async ({
  page,
}) => {
  const { start, until, title } = EVENTS.jam;
  const month = monthOf(EVENTS.concert.start);
  await page.goto(`/events?month=${month}`);

  const concert = cell(page, month, dayOf(EVENTS.concert.start));
  await expect(concert.getByRole("link", { name: EVENTS.concert.title })).toHaveAttribute(
    "href",
    `/events/${EVENTS.concert.slug}`,
  );

  // Every date of the weekly jam in this month, and nothing on other days.
  const { start: from, end: to } = monthRange(month);
  const jamDates = occurrencesBetween(
    readSchedule(start, { frequency: "weekly", until })!,
    from,
    to,
  );
  await expect(grid(page, month).getByRole("link", { name: title })).toHaveCount(jamDates.length);
  for (const date of jamDates) {
    await expect(
      cell(page, month, dayOf(date.toISOString())).getByRole("link", { name: title }),
    ).toHaveCount(1);
  }
});

test("a visitor sees a members-only event on the calendar, locked, without its place", async ({
  page,
  request,
}) => {
  const { start, title, slug } = EVENTS.social;
  const month = monthOf(start);
  await page.goto(`/events?month=${month}`);
  const link = cell(page, month, dayOf(start)).getByRole("link", {
    name: `${title}, members only`,
  });
  await expect(link).toHaveAttribute("href", `/events/${slug}`);

  const card = comingUp(page).getByRole("article").filter({ hasText: title });
  await expect(card).toContainText("Members only");
  await expect(card).toContainText("Location visible to members");

  const html = await (await request.get(`/events?month=${month}`)).text();
  expect(html).not.toContain(MEMBERS_ONLY_MARKER);
  expect(html).not.toContain(VENUES.secret.address);
});

test("the category filters narrow the grid and Coming up, and the address keeps them", async ({
  page,
}) => {
  const month = monthOf(EVENTS.concert.start);
  await page.goto(`/events?month=${month}`);
  const filters = page.getByRole("group", { name: "Event category" });
  await expect(filters.getByRole("button", { name: "All" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await filters.getByRole("button", { name: "Jam" }).click();
  await expect(filters.getByRole("button", { name: "Jam" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page).toHaveURL(`/events?month=${month}&category=jam`);
  await expect(grid(page, month).getByRole("link", { name: EVENTS.concert.title })).toHaveCount(0);
  await expect(comingUp(page).getByText(EVENTS.concert.title)).toHaveCount(0);
  await expect(comingUp(page).getByText(EVENTS.jam.title)).toBeVisible();

  // The next month keeps the filter; going back to "All" shows the concert again.
  const next = addMonths(month, 1);
  await page.getByRole("link", { name: `Next month, ${monthName(next)}` }).click();
  await expect(page).toHaveURL(`/events?month=${next}&category=jam`);
  await expect(
    page.getByRole("group", { name: "Event category" }).getByRole("button", { name: "Jam" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goto(`/events?month=${month}&category=jam`);
  await page
    .getByRole("group", { name: "Event category" })
    .getByRole("button", { name: "All" })
    .click();
  await expect(page).toHaveURL(`/events?month=${month}`);
  await expect(grid(page, month).getByRole("link", { name: EVENTS.concert.title })).toBeVisible();
});

test("Back and Forward bring back the view and category the address names", async ({ page }) => {
  const month = monthOf(EVENTS.concert.start);
  const before = addMonths(month, -1);
  const next = addMonths(month, 1);
  const categories = page.getByRole("group", { name: "Event category" });
  const views = page.getByRole("group", { name: "Show the calendar as" });
  await page.goto(`/events?month=${month}`);
  await categories.getByRole("button", { name: "Jam" }).click();
  await page.getByRole("link", { name: `Next month, ${monthName(next)}` }).click();
  await expect(page).toHaveURL(`/events?month=${next}&category=jam`);

  // Back: the address says Jam, and so does the calendar.
  await page.goBack();
  await expect(page).toHaveURL(`/events?month=${month}&category=jam`);
  await expect(categories.getByRole("button", { name: "Jam" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    grid(page, month).getByRole("link", { name: EVENTS.jam.title }).first(),
  ).toBeVisible();
  await expect(grid(page, month).getByRole("link", { name: EVENTS.concert.title })).toHaveCount(0);

  // The list from there, a month back and Back again: still the list, still jams.
  await views.getByRole("button", { name: "List" }).click();
  await page.getByRole("link", { name: `Previous month, ${monthName(before)}` }).click();
  await expect(page).toHaveURL(`/events?month=${before}&view=list&category=jam`);
  await page.goBack();
  await expect(page).toHaveURL(`/events?month=${month}&category=jam&view=list`);
  await expect(views.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(categories.getByRole("button", { name: "Jam" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the list view shows the month's dates as cards, and moves between months", async ({
  page,
}) => {
  const month = monthOf(EVENTS.concert.start);
  await page.goto(`/events?month=${month}`);
  await page
    .getByRole("group", { name: "Show the calendar as" })
    .getByRole("button", { name: "List" })
    .click();
  await expect(page).toHaveURL(`/events?month=${month}&view=list`);
  await expect(page.getByRole("table")).toHaveCount(0);
  const list = page.getByRole("region", { name: monthName(month) });
  const card = list.getByRole("article").filter({ hasText: EVENTS.concert.title });
  await expect(card).toContainText(VENUES.open.name);
  await expect(card).toContainText("$15 · Members $10");
  await expectNoSidewaysScroll(page);

  const next = addMonths(month, 1);
  await page.getByRole("link", { name: `Next month, ${monthName(next)}` }).click();
  await expect(page).toHaveURL(`/events?month=${next}&view=list`);
  await expect(page.getByRole("region", { name: monthName(next) })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("a search by town, venue or name narrows both views, and the address keeps it", async ({
  page,
}) => {
  const month = monthOf(EVENTS.concert.start);
  const inGrid = (title: string) => grid(page, month).getByRole("link", { name: title }).first();
  await page.goto(`/events?month=${month}`);

  // By town, from the venue's address: a visitor isn't told where the members' social is.
  await searchBox(page).fill("riverbend");
  await expect(page).toHaveURL(`/events?month=${month}&q=riverbend`);
  await expect(comingUp(page).getByText(EVENTS.social.title)).toHaveCount(0);
  await expect(comingUp(page).getByText(EVENTS.jam.title)).toBeVisible();
  await expect(inGrid(EVENTS.concert.title)).toBeVisible();

  // By venue and name, in the grid and in the list.
  await searchBox(page).fill("old mill open concert");
  await expect(comingUp(page).getByText(EVENTS.jam.title)).toHaveCount(0);
  await expect(inGrid(EVENTS.concert.title)).toBeVisible();
  await expect(inGrid(EVENTS.jam.title)).toHaveCount(0);
  await page.getByRole("button", { name: "List" }).click();
  const list = page.getByRole("region", { name: monthName(month) });
  await expect(list.getByText(EVENTS.concert.title)).toBeVisible();
  await expect(list.getByText(EVENTS.jam.title)).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  // The next month keeps the search. One that finds nothing says so, and Back brings the first back.
  const next = addMonths(month, 1);
  await page.getByRole("link", { name: `Next month, ${monthName(next)}` }).click();
  await expect(page).toHaveURL(`/events?month=${next}&view=list&q=old+mill+open+concert`);
  await searchBox(page).fill("nowhere");
  await expect(page.getByRole("main").getByRole("status")).toHaveText(
    `0 dates in ${monthName(next)} and 0 events coming up match “nowhere”`,
  );
  await expect(
    page.getByText(`Nothing on the calendar in ${monthName(next)} matches “nowhere”.`),
  ).toBeVisible();
  await page.goBack();
  await expect(searchBox(page)).toHaveValue("old mill open concert");
  await expect(list.getByText(EVENTS.concert.title)).toBeVisible();
});

test("the Events link shows every event again after a search and an event's page", async ({
  page,
}) => {
  await page.goto("/events");
  await searchBox(page).fill("weekly jam");
  await expect(page).toHaveURL("/events?q=weekly+jam");
  await comingUp(page).getByRole("link", { name: EVENTS.jam.title }).click();
  await expect(page.getByRole("heading", { level: 1, name: EVENTS.jam.title })).toBeVisible();
  // The footer's link, which is there at any width.
  await page.getByRole("contentinfo").getByRole("link", { name: "Events", exact: true }).click();
  await expect(comingUp(page).getByText(EVENTS.concert.title)).toBeVisible();
  await expect(searchBox(page)).toHaveValue("");
  await expect(page).toHaveURL("/events");
});

test("a search by place finds a members-only event only for a member who may see it", async ({
  page,
}) => {
  const month = monthOf(EVENTS.social.start);
  const social = grid(page, month).getByRole("link", { name: EVENTS.social.title });
  const byPlace = `/events?month=${month}&q=hidden+lane`; // from VENUES.secret.address
  await page.goto(byPlace);
  await expect(page.getByRole("main").getByRole("status")).toContainText("0 dates in");
  await expect(social).toHaveCount(0);
  await searchBox(page).fill(EVENTS.social.title);
  await expect(social).toBeVisible();

  await signIn(page);
  await page.goto(byPlace);
  await expect(social).toBeVisible();
});

test("every event says who posted it in words, and a key explains the marks", async ({
  page,
  request,
}) => {
  const month = monthOf(EVENTS.concert.start);
  await page.goto(`/events?month=${month}`);
  await expect(page.getByRole("list", { name: "Key" }).getByRole("listitem")).toHaveText([
    "Posted by the Blues Society",
    "Posted by a member",
  ]);
  const bySociety = `${EVENTS.concert.title}, posted by the Blues Society`;
  await expect(grid(page, month).getByRole("link", { name: bySociety })).toBeVisible();
  const card = (title: string) => comingUp(page).getByRole("article").filter({ hasText: title });
  await expect(card(EVENTS.concert.title)).toContainText("Posted by the Blues Society");
  await expect(card(EVENTS.jam.title)).toContainText("Posted by a member");

  // A member's gig, a venue director's event, and a gig whose member's account is deleted.
  for (const { start, title } of [EVENTS.jam, EVENTS.jukeJoint, EVENTS.past]) {
    const address = `/events?month=${monthOf(start)}`;
    await page.goto(address);
    const byMember = { name: `${title}, posted by a member` };
    await expect(grid(page, monthOf(start)).getByRole("link", byMember).first()).toBeVisible();
    // Never which member.
    const html = await (await request.get(address)).text();
    expect(html).not.toContain(SENDER.name);
    expect(html).not.toContain(SENDER.profileId);
  }
});

test("Coming up lists each event once, at its next date, with the calendar feed's links", async ({
  page,
  baseURL,
}) => {
  await page.goto("/events");
  const list = comingUp(page);
  // The weekly jam once, though it repeats; the past show not at all.
  await expect(list.getByRole("article").filter({ hasText: EVENTS.jam.title })).toHaveCount(1);
  await expect(list.getByText(EVENTS.past.title)).toHaveCount(0);
  await expect(list.getByRole("article").first()).toContainText(EVENTS.jam.title);

  const feed = `${baseURL}/events/feed.ics`;
  const webcal = feed.replace(/^http:/, "webcal:");
  await expect(list.getByRole("link", { name: "Apple Calendar" })).toHaveAttribute("href", webcal);
  await expect(list.getByRole("link", { name: "Google Calendar" })).toHaveAttribute(
    "href",
    `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
  );
  await expect(list.getByRole("link", { name: "Outlook" })).toHaveAttribute(
    "href",
    `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feed)}&name=Ozark+Blues+Society+events`,
  );
  await expect(list.getByRole("link", { name: feed })).toHaveAttribute("href", feed);
});

test("the feed holds every event, members-only ones without their details, whoever asks", async ({
  page,
}) => {
  // Signed in as an active member: the feed is the same as a visitor's.
  await signIn(page);

  const response = await page.request.get("/events/feed.ics");
  expect(response.headers()["content-type"]).toBe("text/calendar; charset=utf-8");
  expect(response.headers()["cache-control"]).toBe("public, max-age=3600");
  const file = (await response.text()).replace(/\r\n /g, "");
  expect(file).toContain("X-WR-CALNAME:Ozark Blues Society events\r\n");
  for (const { title } of [EVENTS.concert, EVENTS.jam, EVENTS.past]) {
    expect(file).toContain(`SUMMARY:${title}\r\n`);
  }
  expect(file).toContain(`SUMMARY:${EVENTS.social.title} (members only)\r\n`);
  expect(file).toMatch(/RRULE:FREQ=WEEKLY;UNTIL=\d{8}T\d{6}Z\r\n/);
  expect(file).not.toContain(MEMBERS_ONLY_MARKER);
});
