import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readSchedule, upcomingOccurrences } from "../lib/events/occurrences";
import {
  BOOKING_CONTACT_MARKER,
  DIRECTORY,
  DIRECTORY_MARKER,
  JUKE_JOINT,
  PAGES,
} from "./fixtures/sanity-content.mts";
import { DRAFT_VENUE, EVENTS, VENUES } from "./fixtures/sanity-events.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { openSharedPreviewLink } from "./support/sanity";

// Each venue's page (backlog V-3, decisions 0024 and 0030): /venues/<web address>, from the e2e
// stand-in for Sanity (e2e/fixtures/sanity-events.mts and sanity-content.mts), in the desktop and
// phone (390px) projects. Venues are public, so the page is the same for everyone: the venue's
// place, the details from its Directory entry that everyone may see, and its upcoming events for
// everyone. These tests show that a booking contact never reaches the page, not even for a Band
// member who gets it in the directory, and that a members-only event never shows on its venue's
// page, not even for a member who may see the event. The members are the synthetic fixture
// members (scripts/fixtures/members.mts).
const MEMBERS = {
  // an active Individual member: sees every members-only event, and no booking contact;
  individual: "shannon.oneal@example.com",
  // an active Band member: gets the booking contacts in the venue directory.
  band: "tasha.moore@example.com",
};

const venuePath = (slug: string) => `/venues/${slug}`;
const OLD_MILL = venuePath(VENUES.open.slug);
const SECRET_HALL = venuePath(VENUES.secret.slug);
const JUKE_JOINT_PAGE = venuePath(JUKE_JOINT.slug);
const DIRECTORY_PAGE = `/${PAGES.venues.slug}`;

/** What only Band, Business and Sponsor members may get, in the directory only. */
const CONTACTS = [
  BOOKING_CONTACT_MARKER,
  DIRECTORY.contact.name,
  DIRECTORY.contact.email,
  DIRECTORY.contact.phone,
  DIRECTORY.desk.name,
  DIRECTORY.desk.email,
];
/** The Juke Joint's Directory details, which everyone may see. */
const JUKE_JOINT_DETAILS = ["150", `E2E door split ${DIRECTORY_MARKER}`, "E2E backline drum kit"];
/** What would give away the members-only social: on no venue's page, for anyone. */
const SOCIAL = [EVENTS.social.title, EVENTS.social.slug];

// Nothing leaves the machine. Loopback stays open for the site and the stand-in.
test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => route.abort(),
  );
});

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

/**
 * Everything the server sends for a page: its HTML, and the RSC payload a navigation fetches.
 * `request` carries the cookies of whoever is asking.
 */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status(), path).toBe(200);
  expect(rsc.status(), path).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

/** The page fits the screen: nothing makes it scroll sideways (the phone project is 390px). */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "pixels the page is wider than the screen").toBeLessThanOrEqual(0);
}

const details = (page: Page) =>
  page.getByRole("main").getByRole("region", { name: "Venue details" });
const upcoming = (page: Page) =>
  page.getByRole("main").getByRole("region", { name: "Upcoming events" });

/**
 * The Old Mill's dates still to come, from the fixtures' schedules: every date of the weekly jam
 * up to its last, and the concert. Both are within the year the page looks ahead.
 */
function oldMillDates(): { title: string; startsAt: string }[] {
  const jam = readSchedule(EVENTS.jam.start, { frequency: "weekly", until: EVENTS.jam.until })!;
  return [
    ...upcomingOccurrences(jam, new Date(), 100).map((start) => ({
      title: EVENTS.jam.title,
      startsAt: start.toISOString(),
    })),
    { title: EVENTS.concert.title, startsAt: new Date(EVENTS.concert.start).toISOString() },
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

test.describe("a visitor", () => {
  test("sees a venue's place and its upcoming events, soonest first, each linking to its page", async ({
    page,
  }) => {
    await page.goto(OLD_MILL);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: VENUES.open.name })).toBeVisible();
    await expect(page).toHaveTitle(`${VENUES.open.name} · Ozark Blues Society`);
    await expect(details(page)).toContainText(VENUES.open.address);
    await expect(details(page).getByRole("link", { name: "Map and directions" })).toHaveAttribute(
      "href",
      VENUES.open.mapUrl,
    );
    // No Directory entry, so no details beyond where it is.
    await expect(details(page).getByRole("term")).toHaveText(["Where"]);

    // Every date of the weekly jam, and the concert, in order; the past show is over.
    const dates = oldMillDates();
    expect(dates.length).toBeGreaterThan(2);
    const cards = upcoming(page).getByRole("article");
    await expect(cards.getByRole("heading", { level: 3 })).toHaveText(
      dates.map((date) => date.title),
    );
    expect(
      await cards
        .locator("time")
        .evaluateAll((times) => times.map((time) => time.getAttribute("datetime"))),
    ).toEqual(dates.map((date) => date.startsAt));
    await expect(upcoming(page)).not.toContainText(EVENTS.past.title);
    // The cards leave out the venue's name: every event here is at this venue.
    await expect(upcoming(page)).not.toContainText(VENUES.open.name);
    await expect(main.getByRole("link", { name: "See the full calendar" })).toHaveAttribute(
      "href",
      "/events",
    );
    await expectNoSidewaysScroll(page);

    // A card leads to its event's page, whose venue leads back here.
    await cards.getByRole("link", { name: EVENTS.concert.title }).click();
    await expect(page).toHaveURL(`/events/${EVENTS.concert.slug}`);
    const where = main.getByRole("region", { name: "Event details" });
    await where.getByRole("link", { name: VENUES.open.name }).click();
    await expect(page).toHaveURL(OLD_MILL);
    await expect(main.getByRole("heading", { level: 1, name: VENUES.open.name })).toBeVisible();
  });

  test("sees a directory venue's public details, and gets to its page from the directory", async ({
    page,
  }) => {
    await page.goto(DIRECTORY_PAGE);
    const table = page.getByRole("main").getByRole("table", { name: DIRECTORY.heading });
    await table.getByRole("link", { name: DIRECTORY.venues.jukeJoint }).click();
    await expect(page).toHaveURL(JUKE_JOINT_PAGE);

    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 1, name: DIRECTORY.venues.jukeJoint }),
    ).toBeVisible();
    await expect(details(page).getByRole("term")).toHaveText([
      "Where",
      "Capacity",
      "How it pays",
      "Notes",
    ]);
    await expect(details(page).getByRole("definition")).toHaveText([
      new RegExp(`^${JUKE_JOINT.address}`),
      ...JUKE_JOINT_DETAILS,
    ]);
    // getByRole leaves out the directory page, which the router keeps hidden after the navigation.
    await expect(details(page)).not.toContainText(/booking/i);
    // Its one event is further ahead than the page looks (a year).
    await expect(upcoming(page)).toContainText(
      "Nothing on the calendar here yet. Check back soon.",
    );
    await expect(upcoming(page).getByRole("article")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  });

  test("a long web address in a venue's notes wraps, and its lines stay apart", async ({
    page,
  }) => {
    await page.goto(venuePath(DIRECTORY.slugs.courthouse));
    const notes = details(page).getByRole("definition").last();
    // As shown, line break included: toHaveText would treat it as a space.
    await expect.poll(() => notes.innerText()).toBe(DIRECTORY.longNotes);
    await expectNoSidewaysScroll(page);
  });

  test("the API: a venue's page holds its public details and no booking contact", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");
    // `request` has no cookies: what anyone on the internet gets from the page's HTML and RSC.
    const sent = await everythingSent(request, JUKE_JOINT_PAGE);
    for (const detail of [JUKE_JOINT.address, ...JUKE_JOINT_DETAILS]) {
      expect(sent, detail).toContain(detail);
    }
    for (const contact of CONTACTS) expect(sent, contact).not.toContain(contact);
    // The Riverbend venue's entry has a desk contact, and the courthouse's none.
    for (const slug of [DIRECTORY.slugs.riverbend, DIRECTORY.slugs.courthouse]) {
      const other = await everythingSent(request, venuePath(slug));
      for (const contact of CONTACTS) expect(other, `${slug}: ${contact}`).not.toContain(contact);
    }
  });

  test("never sees a members-only event on its venue's page, or where it is", async ({ page }) => {
    // The social's page keeps its place for members, so there's no link to the venue...
    await page.goto(`/events/${EVENTS.social.slug}`);
    const where = page.getByRole("main").getByRole("region", { name: "Event details" });
    await expect(where).toContainText("Location visible to members");
    await expect(where.getByRole("link", { name: VENUES.secret.name })).toHaveCount(0);

    // ...and the venue's own page, public like every venue, lists no event.
    await page.goto(SECRET_HALL);
    await expect(
      page.getByRole("main").getByRole("heading", { level: 1, name: VENUES.secret.name }),
    ).toBeVisible();
    await expect(upcoming(page)).toContainText("Nothing on the calendar here yet.");
    const sent = await everythingSent(page.request, SECRET_HALL);
    for (const text of SOCIAL) expect(sent, text).not.toContain(text);
  });

  test("gets the site's not-found page for a venue that doesn't exist or isn't published", async ({
    page,
  }) => {
    for (const path of [
      venuePath("no-such-venue"),
      venuePath("Not-A-Web-Address"),
      venuePath(DRAFT_VENUE.slug),
      "/venues",
    ]) {
      await page.goto(path);
      await expect(page.getByText("This page could not be found."), path).toBeVisible();
      await expect(page, path).toHaveTitle("Page not found · Ozark Blues Society");
      // The streamed not-found page repeats its tags in the body; the head's is the one that counts.
      await expect(page.locator('head meta[name="robots"]'), path).toHaveAttribute(
        "content",
        /noindex/,
      );
      await expect(page.getByRole("main"), path).not.toContainText(DRAFT_VENUE.name);
    }
  });

  test("a shared preview link shows the page of a venue that's only a draft", async ({ page }) => {
    // The draft venue's 404 above is for being unpublished: a preview, which shows drafts, has it.
    await openSharedPreviewLink(page, venuePath(DRAFT_VENUE.slug));
    await expect(
      page.getByRole("main").getByRole("heading", { level: 1, name: DRAFT_VENUE.name }),
    ).toBeVisible();
    await expect(details(page)).toContainText(DRAFT_VENUE.address);
  });

  test("a link to a venue's page shows its name and what it's about", async ({ page }) => {
    const meta = (key: string) => page.locator(`meta[property="${key}"], meta[name="${key}"]`);
    await page.goto(OLD_MILL);
    const title = `${VENUES.open.name} · Ozark Blues Society`;
    const description = `Blues shows, jams and events coming up at ${VENUES.open.name}, ${VENUES.open.address}, and how to find it.`;
    await expect(meta("description")).toHaveAttribute("content", description);
    await expect(meta("og:title")).toHaveAttribute("content", title);
    await expect(meta("og:description")).toHaveAttribute("content", description);
    await expect(meta("og:site_name")).toHaveAttribute("content", "Ozark Blues Society");
    // The site's logo: a venue has no photo.
    await expect(meta("og:image")).toHaveAttribute(
      "content",
      /^http:\/\/localhost:3000\/opengraph-image\.jpg\?/,
    );
  });
});

test.describe("a member", () => {
  test("the API: a Band member gets no booking contact on a venue's page, only in the directory", async ({
    page,
  }) => {
    await signIn(page, MEMBERS.band);
    await page.goto(JUKE_JOINT_PAGE);
    await expect(details(page).getByRole("definition")).toHaveText([
      new RegExp(`^${JUKE_JOINT.address}`),
      ...JUKE_JOINT_DETAILS,
    ]);
    await expectNoSidewaysScroll(page);

    // page.request carries the member's session cookies: the directory gives them the contacts...
    const directory = await everythingSent(page.request, DIRECTORY_PAGE);
    expect(directory).toContain(DIRECTORY.contact.email);
    // ...and the venues' pages never do.
    for (const slug of [JUKE_JOINT.slug, DIRECTORY.slugs.riverbend]) {
      const sent = await everythingSent(page.request, venuePath(slug));
      for (const contact of CONTACTS) expect(sent, `${slug}: ${contact}`).not.toContain(contact);
    }
  });

  test("sees where a members-only event is, but never the event on that venue's page", async ({
    page,
  }) => {
    await signIn(page, MEMBERS.individual);
    // The member may see the social and its place, which links to the venue's page...
    await page.goto(`/events/${EVENTS.social.slug}`);
    const where = page.getByRole("main").getByRole("region", { name: "Event details" });
    await where.getByRole("link", { name: VENUES.secret.name }).click();
    await expect(page).toHaveURL(SECRET_HALL);

    // ...where the social isn't listed: the venue's page is the same for everyone.
    await expect(upcoming(page)).toContainText("Nothing on the calendar here yet.");
    await expect(upcoming(page).getByRole("article")).toHaveCount(0);
    const sent = await everythingSent(page.request, SECRET_HALL);
    for (const text of SOCIAL) expect(sent, text).not.toContain(text);
    // The Old Mill's page doesn't list it either.
    const oldMill = await everythingSent(page.request, OLD_MILL);
    expect(oldMill).toContain(EVENTS.concert.title);
    for (const text of SOCIAL) expect(oldMill, text).not.toContain(text);
  });
});
