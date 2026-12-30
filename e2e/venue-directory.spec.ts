import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  BOOKING_CONTACT_MARKER,
  DIRECTORY,
  DIRECTORY_MARKER,
  DROPPED_FIELD_MARKER,
  PAGES,
} from "./fixtures/sanity-content.mts";
import { expectFocusOutline } from "./support/focus-outline";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { openSharedPreviewLink } from "./support/sanity";

// The venue directory (backlog M-9, decisions 0001 and 0041, board-decisions §1), from the e2e
// stand-in for Sanity (e2e/fixtures/sanity-content.mts), in the desktop and phone (390px)
// projects. It sits on a page open to everyone. These tests show that members with an active
// membership, at any level, get every venue with the board's columns, and that visitors and members
// whose membership has ended get a lock with a way to join: no search, no list, and nothing from
// the directory in what the server sends them, in the HTML or the RSC payload. The members are the
// synthetic fixture members (scripts/fixtures/members.mts).
const MEMBERS = {
  // active members, one at each level;
  individual: "shannon.oneal@example.com",
  artist: "tasha.moore@example.com",
  sponsor: "margaret.sloan@example.com",
  // an Artist member whose membership ended 120 days ago.
  lapsed: "cole.barrett@example.com",
};

const PATH = `/${PAGES.venues.slug}`;

/** What's in the directory: every venue, its address and its page's, the contacts and the notes. */
const DIRECTORY_DATA = [
  ...Object.values(DIRECTORY.venues),
  ...Object.values(DIRECTORY.addresses),
  ...Object.values(DIRECTORY.slugs),
  DIRECTORY.contact.phone,
  BOOKING_CONTACT_MARKER, // in the Juke Joint's contact's name
  DIRECTORY.desk.name,
  DIRECTORY_MARKER, // in the Juke Joint's notes
  DIRECTORY.notes.riverbend,
  "E2E load in at 5", // in the Courthouse Stage's notes
];
/** What nobody gets: an entry with no venue yet, and what the board dropped from the directory. */
const FOR_NOBODY = [DIRECTORY.unfinished, DROPPED_FIELD_MARKER];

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
 * Everything the server sends for the page: its HTML, and the RSC payload a navigation fetches.
 * `request` carries the cookies of whoever is asking.
 */
async function everythingSent(request: APIRequestContext): Promise<string> {
  const html = await request.get(PATH);
  const rsc = await request.get(PATH, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

/** Nothing from the directory is in what the server sent, though the page's heading for it is. */
function expectNothingOfTheDirectory(sent: string) {
  expect(sent).toContain(DIRECTORY.heading);
  for (const data of [...DIRECTORY_DATA, ...FOR_NOBODY]) expect(sent, data).not.toContain(data);
}

/** The page fits the screen: nothing makes it scroll sideways (the phone project is 390px). */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "pixels the page is wider than the screen").toBeLessThanOrEqual(0);
}

/** A lock saying `title` where the directory would be: no search box, and no table. */
async function expectLock(page: Page, title: string) {
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: DIRECTORY.heading })).toBeVisible();
  await expect(main.getByRole("heading", { level: 3, name: title })).toBeVisible();
  await expect(main.getByRole("searchbox")).toHaveCount(0);
  await expect(main.getByRole("table")).toHaveCount(0);
  await expectNoSidewaysScroll(page);
}

test("the API: a visitor is sent nothing from the directory", async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");
  // `request` has no cookies: what anyone on the internet gets from the page's HTML and RSC.
  const sent = await everythingSent(request);
  expect(sent).toContain("E2E text for everyone, above the directory.");
  expectNothingOfTheDirectory(sent);
});

test("a visitor sees the page, and that its directory is for members, with a link to join", async ({
  page,
}) => {
  await page.goto(PATH);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: PAGES.venues.title })).toBeVisible();
  await expect(main.getByText("E2E text for everyone, above the directory.")).toBeVisible();
  await expectLock(page, "This directory is for members");
  await expect(main.getByText("Sign in or join to see it.")).toBeVisible();
  await expect(main.getByRole("link", { name: "Join now" })).toHaveAttribute("href", "/join");

  // Its own Sign in brings a member back here, to the directory (the header has another).
  await main.getByRole("link", { name: "Sign in" }).click();
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(MEMBERS.individual);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(PATH);
  await expect(main.getByRole("table", { name: DIRECTORY.heading })).toBeVisible();
});

test("active members, at every level, get every venue with the board's columns", async ({
  page,
}) => {
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: DIRECTORY.heading });
  for (const email of [MEMBERS.individual, MEMBERS.artist, MEMBERS.sponsor]) {
    await page.context().clearCookies();
    await signIn(page, email);
    await page.goto(PATH);
    await expect(table.getByRole("columnheader"), email).toHaveText([
      "Venue",
      "Address",
      "Phone",
      "Contact name",
      "Notes",
    ]);
    // By name, and never the entry that has no venue yet.
    const rows = [
      [DIRECTORY.venues.courthouse, DIRECTORY.addresses.courthouse, "", ""],
      [
        DIRECTORY.venues.jukeJoint,
        DIRECTORY.addresses.jukeJoint,
        DIRECTORY.contact.phone,
        DIRECTORY.contact.name,
      ],
      [DIRECTORY.venues.riverbend, DIRECTORY.addresses.riverbend, "", DIRECTORY.desk.name],
    ];
    const notes = [
      DIRECTORY.notes.courthouse,
      DIRECTORY.notes.jukeJoint,
      DIRECTORY.notes.riverbend,
    ];
    await expect(table.getByRole("rowheader"), email).toHaveText(rows.map(([venue]) => venue));
    await expect(table.getByRole("cell"), email).toHaveText(
      rows.flatMap(([, ...cells], row) => [...cells, notes[row]]),
    );
    await expect(main.getByRole("heading", { level: 3 })).toHaveCount(0);
  }

  // On a phone too, where the table scrolls sideways in its card, a phone number is one line.
  const phone = table.getByText(DIRECTORY.contact.phone, { exact: true });
  const lines = await phone.evaluate((element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return new Set([...text.getClientRects()].map(({ top }) => Math.round(top))).size;
  });
  expect(lines, "lines the phone number takes").toBe(1);

  // The search looks in every column: a contact's name, and what's ticked in the notes.
  const search = main.getByRole("searchbox", { name: "Search the directory" });
  await search.fill("events desk");
  await expect(table.getByRole("rowheader")).toHaveText([DIRECTORY.venues.riverbend]);
  await search.fill("house pa");
  await expect(table.getByRole("rowheader")).toHaveText([DIRECTORY.venues.jukeJoint]);
  await expect(main.getByText("Showing 1 of 3")).toBeVisible();
  await expectNoSidewaysScroll(page);

  // page.request carries the member's session cookies.
  const sent = await everythingSent(page.request);
  for (const data of DIRECTORY_DATA) expect(sent, data).toContain(data);
  for (const data of FOR_NOBODY) expect(sent, data).not.toContain(data);
});

test("a member sees when the table has the keyboard focus, and scrolls it with the arrow keys", async ({
  page,
}, testInfo) => {
  await signIn(page, MEMBERS.individual);
  await page.goto(PATH);
  const table = page.getByRole("region", { name: DIRECTORY.heading });
  await expectFocusOutline(page, table);

  // On a phone the table is wider than its card. It scrolls there, and the page stays put.
  if (testInfo.project.name === "phone") {
    await table.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollX), "how far the page moved").toBe(0);
    await expectNoSidewaysScroll(page);
  }
});

test("the API: a member whose membership has ended is sent nothing from the directory", async ({
  page,
}) => {
  await signIn(page, MEMBERS.lapsed);
  await page.goto(PATH);
  await expectLock(page, "Your membership has ended");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Renew" })).toHaveAttribute("href", "/join");
  // Signed in already: the lock doesn't offer to sign in.
  await expect(main.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  expectNothingOfTheDirectory(await everythingSent(page.request));
});

test("a shared preview link shows a visitor nothing from the directory", async ({ page }) => {
  await openSharedPreviewLink(page, PATH);
  // The draft's title shows, so the preview is on...
  await expect(page.getByRole("heading", { level: 1 })).toContainText("(draft)");
  await expectLock(page, "This directory is for members");
  // ...and page.request carries the preview's cookie, so the server answered with drafts.
  const sent = await everythingSent(page.request);
  expect(sent).toContain("(draft)");
  expectNothingOfTheDirectory(sent);
});
