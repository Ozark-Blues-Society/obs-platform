import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { repeatText } from "../lib/events/describe";
import { readSchedule, upcomingOccurrences } from "../lib/events/occurrences";
import {
  eventDateParts,
  formatCalendarDate,
  formatSocietyLongDate,
  formatSocietyShortDate,
  societyMonth,
} from "../lib/society-time";
import { EVENT_PHOTOS, EVENTS, VENUES } from "./fixtures/sanity-events.mts";
import {
  BOOKING_CONTACT_MARKER,
  DIRECTORY,
  JUKE_JOINT,
  MEMBERS_ONLY_MARKER,
  PAGES,
} from "./fixtures/sanity-content.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";

// The events calendar (backlog P-2): event pages and "Add to calendar", on events from the e2e
// stand-in for Sanity (e2e/fixtures/sanity-events.mts), with the synthetic fixture members
// (scripts/fixtures/members.mts). Every test runs on a desktop and on a 390px phone.

// Nothing leaves the machine: the photos' Sanity CDN addresses and the video player fail at once,
// as if offline. Loopback stays open for the site and the stand-ins.
test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => route.abort(),
  );
});

const MEMBERS = {
  // an active Individual member: sees every members-only event;
  individual: "shannon.oneal@example.com",
  // an Individual member whose membership ended 14 days ago;
  lapsed: "lena.park@example.com",
  // an active Artist member, who also gets the venues' booking contacts in the venue directory.
  artist: "tasha.moore@example.com",
};

/** The venues' booking contacts, which only the venue directory may show, to active members. */
const BOOKING_CONTACTS = [
  BOOKING_CONTACT_MARKER, // in the Juke Joint's contact's name
  DIRECTORY.contact.email,
  DIRECTORY.contact.phone,
  DIRECTORY.desk.name,
  DIRECTORY.desk.email,
];

const eventUrl = (slug: string) => `/events/${slug}`;
const calendarUrl = (slug: string) => `/events/${slug}/calendar.ics`;
const FEED_URL = "/events/feed.ics";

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

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}

const details = (page: Page) => page.getByRole("region", { name: "Event details" });

/** A photo in `scope`, by its alt text: from Sanity's image CDN, sized for the screen. */
async function expectPhoto(scope: Locator, alt: string, asset: string) {
  const photo = scope.getByRole("img", { name: alt });
  await expect(photo).toHaveAttribute(
    "src",
    new RegExp(`^https://cdn\\.sanity\\.io/images/e2estandin/[\\w-]+/${asset}-1600x900\\.jpg\\?`),
  );
  return photo;
}

/** Whether the screen is wide enough for the page's two columns (Tailwind's lg, 64rem). */
const twoColumns = (page: Page) => page.viewportSize()!.width >= 1024;

/** Where a part of the page is drawn. */
async function box(locator: Locator) {
  const found = await locator.boundingBox();
  expect(found, "a part of the page that's drawn").not.toBeNull();
  return found!;
}

/** A calendar file's text with its folded lines joined again (RFC 5545), so no value is split. */
async function icsText(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path);
  expect(response.status()).toBe(200);
  return (await response.text()).replace(/\r\n /g, "");
}

/** An event's calendar file (its "Add to calendar"), as icsText reads it. */
const calendarText = (request: APIRequestContext, slug: string) =>
  icsText(request, calendarUrl(slug));

test.describe("a visitor", () => {
  test("sees an event's date, place and prices, and adds it to a calendar", async ({
    page,
    request,
  }) => {
    const { slug, title, start } = EVENTS.concert;
    await page.goto(eventUrl(slug));
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page).toHaveTitle(`${title} · Ozark Blues Society`);
    const facts = details(page);
    await expect(facts).toContainText(
      `${formatSocietyLongDate(start)} · ${eventDateParts(start).time}`,
    );
    await expect(facts).toContainText(VENUES.open.name);
    await expect(facts).toContainText(VENUES.open.address);
    await expect(facts.getByRole("link", { name: "Map and directions" })).toHaveAttribute(
      "href",
      VENUES.open.mapUrl,
    );
    await expect(facts).toContainText("$15 · Members $10");
    await expect(facts).not.toContainText("Your member price");
    await expect(page.getByText(`The ${title} in full.`)).toBeVisible();
    await expectNoSidewaysScroll(page);

    const add = facts.getByRole("link", { name: "Add to calendar" });
    await expect(add).toHaveAttribute("href", calendarUrl(slug));
    const file = await request.get(calendarUrl(slug));
    expect(file.headers()["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(file.headers()["content-disposition"]).toBe(`attachment; filename="${slug}.ics"`);
    const text = (await file.text()).replace(/\r\n /g, "");
    expect(text).toContain(`SUMMARY:${title}\r\n`);
    expect(text).toContain(
      `LOCATION:${VENUES.open.name}\\, ${VENUES.open.address.replace(",", "\\,")}`,
    );
    expect(text).toMatch(/\r\nURL:http:\/\/localhost:\d+\/events\/e2e-open-concert\r\n/);
  });

  test("sees the event's photo first, then the description with its own photo and video", async ({
    page,
  }) => {
    const { slug, title } = EVENTS.concert;
    await page.goto(eventUrl(slug));
    const main = page.getByRole("main");
    const photo = await expectPhoto(main, EVENT_PHOTOS.concert, "e2eConcertPhoto1");
    const article = main.getByRole("article");
    await expect(article.getByText(`The ${title} in full.`)).toBeVisible();

    // The page opens with the photo: over the description, and over the details on a phone. On a
    // computer it's beside the details, and the description follows it, however tall they are.
    const [picture, facts, text] = [await box(photo), await box(details(page)), await box(article)];
    const below = text.y - (picture.y + picture.height);
    expect(below, "space between the photo and the description").toBeGreaterThanOrEqual(0);
    if (twoColumns(page)) {
      expect(picture.x + picture.width).toBeLessThanOrEqual(facts.x);
      expect(Math.abs(picture.y - facts.y)).toBeLessThanOrEqual(1);
      expect(below).toBeLessThanOrEqual(33); // the grid's 2rem gap
      // Details taller than the photo and the description together (many dates and prices)
      // don't push the description down.
      await details(page).evaluate(
        (card, height) => {
          (card as HTMLElement).style.minHeight = `${height}px`;
        },
        picture.height + text.height + 400,
      );
      expect(Math.abs((await box(article)).y - text.y)).toBeLessThanOrEqual(1);
    } else {
      expect(picture.y + picture.height).toBeLessThanOrEqual(facts.y);
    }

    // The description is rich text: its photo with the caption, and a video player.
    const { photo: inline, caption, video } = EVENT_PHOTOS.concertDescription;
    await expectPhoto(article, inline, "e2eConcertInline1");
    await expect(article.getByText(caption)).toBeVisible();
    await expect(article.locator(`iframe[title="${video}"]`)).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    await expectNoSidewaysScroll(page);
  });

  test("sees an event without a photo open with its description, beside the details", async ({
    page,
  }) => {
    const { slug, title } = EVENTS.past;
    await page.goto(eventUrl(slug));
    const main = page.getByRole("main");
    await expect(main.getByRole("article").getByText(`The ${title} in full.`)).toBeVisible();
    await expect(main.locator("img")).toHaveCount(0);
    if (twoColumns(page)) {
      const [facts, text] = [await box(details(page)), await box(main.getByRole("article"))];
      expect(Math.abs(text.y - facts.y)).toBeLessThanOrEqual(1);
    }
  });

  test("gets the title, date, photo and a lock for a members-only event, and nothing members-only is sent", async ({
    page,
    request,
  }) => {
    const { slug, title } = EVENTS.social;
    const path = eventUrl(slug);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("main").getByText("Members only", { exact: true })).toBeVisible();
    // The photo is public, like the title.
    await expectPhoto(page.getByRole("main"), EVENT_PHOTOS.social, "e2eSocialPhoto1");
    await expect(details(page)).toContainText("Location visible to members");
    await expect(details(page).getByRole("link", { name: "Add to calendar" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "This event is for members" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent(path)}`,
    );
    await expectNoSidewaysScroll(page);

    expect(await everythingSent(request, path)).not.toContain(MEMBERS_ONLY_MARKER);
    const file = await calendarText(request, slug);
    expect(file).toContain(`SUMMARY:${title} (members only)`);
    expect(file).not.toContain(MEMBERS_ONLY_MARKER);
    expect(file).not.toContain("LOCATION:");
  });

  test("sees how a weekly event repeats, and its next dates", async ({ page }) => {
    const { slug, start, until } = EVENTS.jam;
    const schedule = readSchedule(start, { frequency: "weekly", until })!;
    await page.goto(eventUrl(slug));
    const facts = details(page);
    await expect(facts).toContainText(`${repeatText(schedule)}, ${eventDateParts(start).time}`);
    await expect(facts).toContainText(`Until ${formatCalendarDate(until)}`);
    const next = upcomingOccurrences(schedule, new Date(), 4);
    await expect(facts.getByRole("listitem")).toHaveText(
      next.map((date) => formatSocietyShortDate(date)),
    );
    await expect(facts.getByRole("link", { name: "Add to calendar" })).toBeVisible();
  });

  test("is told an event is over, with nothing to add to a calendar", async ({ page }) => {
    await page.goto(eventUrl(EVENTS.past.slug));
    await expect(details(page)).toContainText("This event is over.");
    await expect(details(page).getByRole("link", { name: "Add to calendar" })).toHaveCount(0);
  });

  test("gets a not-found page for an event that doesn't exist", async ({ page, request }) => {
    await page.goto(eventUrl("no-such-event"));
    await expect(page.getByText("This page could not be found.")).toBeVisible();
    expect((await request.get(calendarUrl("no-such-event"))).status()).toBe(404);
  });
});

test.describe("a member", () => {
  test("sees a members-only event's place and description, and adds it to a calendar", async ({
    page,
  }) => {
    await signIn(page, MEMBERS.individual);
    const { slug, title } = EVENTS.social;
    await page.goto(eventUrl(slug));
    await expectPhoto(page.getByRole("main"), EVENT_PHOTOS.social, "e2eSocialPhoto1");
    await expect(page.getByText(`The ${title} in full. ${MEMBERS_ONLY_MARKER}`)).toBeVisible();
    await expect(details(page)).toContainText(VENUES.secret.name);
    await expect(page.getByRole("heading", { name: "This event is for members" })).toHaveCount(0);
    const file = await calendarText(page.request, slug);
    expect(file).toContain(`SUMMARY:${title}\r\n`);
    expect(file).toContain(`LOCATION:${VENUES.secret.name}`);
  });

  test("sees their member price highlighted", async ({ page }) => {
    await signIn(page, MEMBERS.individual);
    await page.goto(eventUrl(EVENTS.concert.slug));
    await expect(details(page).getByText("Your member price: $10")).toBeVisible();
  });

  test("whose membership has ended is asked to renew, and gets none of a members-only event", async ({
    page,
  }) => {
    await signIn(page, MEMBERS.lapsed);
    const path = eventUrl(EVENTS.social.slug);
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Your membership has ended" })).toBeVisible();
    expect(await everythingSent(page.request, path)).not.toContain(MEMBERS_ONLY_MARKER);
    // No member price for a membership that has ended.
    await page.goto(eventUrl(EVENTS.concert.slug));
    await expect(details(page)).not.toContainText("Your member price");
  });
});

test.describe("an Artist member", () => {
  // A venue's booking contact is on its venue directory entry, for active members (backlog M-9,
  // decision 0041). Events read only the venue: its name and address, never the entry.
  test("gets booking contacts in the venue directory, never with an event at one of its venues", async ({
    page,
  }) => {
    await signIn(page, MEMBERS.artist);
    // The contacts do reach this member, in the directory...
    const directory = await everythingSent(page.request, `/${PAGES.venues.slug}`);
    for (const contact of BOOKING_CONTACTS) expect(directory).toContain(contact);

    // ...and an event at the Juke Joint shows the place, ready for a calendar.
    const { slug, title, start } = EVENTS.jukeJoint;
    await page.goto(eventUrl(slug));
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const facts = details(page);
    await expect(facts).toContainText(DIRECTORY.venues.jukeJoint);
    await expect(facts).toContainText(JUKE_JOINT.address);
    await expect(facts.getByRole("link", { name: "Add to calendar" })).toHaveAttribute(
      "href",
      calendarUrl(slug),
    );

    // The event page (HTML and RSC payload), its calendar file, the feed and the calendar's month
    // each have the venue...
    const sent = {
      "event page": await everythingSent(page.request, eventUrl(slug)),
      "calendar file": await calendarText(page.request, slug),
      feed: await icsText(page.request, FEED_URL),
      calendar: await everythingSent(
        page.request,
        `/events?month=${societyMonth(new Date(start))}`,
      ),
    };
    const address = JUKE_JOINT.address.replace(",", "\\,");
    const location = `LOCATION:${DIRECTORY.venues.jukeJoint}\\, ${address}`;
    expect(sent["event page"]).toContain(JUKE_JOINT.address);
    expect(sent["calendar file"]).toContain(location);
    expect(sent.feed).toContain(`SUMMARY:${title}\r\n`);
    expect(sent.feed).toContain(location);
    expect(sent.calendar).toContain(title);
    expect(sent.calendar).toContain(DIRECTORY.venues.jukeJoint);
    // ...and none of the booking contacts.
    for (const [where, text] of Object.entries(sent)) {
      for (const contact of BOOKING_CONTACTS) {
        expect(text, `${contact} in the ${where}`).not.toContain(contact);
      }
    }
  });
});
