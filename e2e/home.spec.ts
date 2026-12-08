import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { MEMBERS_ONLY_MARKER, POSTS, SPONSORS } from "./fixtures/sanity-content.mts";
import { EVENTS, VENUES } from "./fixtures/sanity-events.mts";
import { HOME_PAGE } from "./fixtures/sanity-site-settings.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { blockSanity } from "./support/sanity";

// The home page (backlog P-1), filled from the e2e stand-in for Sanity: Site settings' words and
// photo (fixtures/sanity-site-settings.mts), the events (fixtures/sanity-events.mts), and the posts
// and sponsors (fixtures/sanity-content.mts). Next up is the soonest event that doesn't repeat: the
// concert, in 6 days. Upcoming events lists the others coming within a year, each once: the weekly
// jam (next in 5 days) and the members' social (in 9). The latest posts that are out are the recap,
// then the two members-only posts, which hold MEMBERS_ONLY_MARKER.

const onPhone = (testInfo: TestInfo) => testInfo.project.name === "phone";

// The hero's photo, the posts' covers and the sponsors' logos are on Sanity's image CDN: keep those
// requests on the machine.
test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

/** Everything the server sends for the page: its HTML, and the RSC payload of a client-side visit. */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

test("home page renders its heading and title", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Ozark Blues Society/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
});

test("home page fits the viewport without horizontal scrolling", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Membership starts at $30 a year." }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a visitor sees the Studio's words, the next events, the latest posts, the sponsors and the membership band", async ({
  page,
}) => {
  await page.goto("/");
  const main = page.getByRole("main");

  await expect(main.getByRole("heading", { level: 1 })).toHaveText(HOME_PAGE.headline);
  await expect(main.getByText(HOME_PAGE.eyebrow)).toBeVisible();
  await expect(main.getByText(HOME_PAGE.intro)).toBeVisible();
  await expect(main.getByRole("link", { name: "Become a Member" })).toHaveAttribute(
    "href",
    "/join",
  );
  await expect(main.getByRole("link", { name: "See Upcoming Shows" })).toHaveAttribute(
    "href",
    "/events",
  );

  const nextUp = main.getByRole("region", { name: "Next up" });
  await expect(nextUp.getByRole("heading", { level: 3 })).toHaveText(EVENTS.concert.title);
  await expect(nextUp.getByText(`${VENUES.open.name} · `, { exact: false })).toBeVisible();
  const details = nextUp.getByRole("link");
  await expect(details).toHaveAttribute("href", `/events/${EVENTS.concert.slug}`);
  // "Details", with the event's name for screen readers. Chromium puts a space before the colon:
  // the name's last part is in its own box inside the button's flex box.
  await expect(details).toHaveAccessibleName(new RegExp(`^Details ?: ${EVENTS.concert.title}$`));

  const upcoming = main.getByRole("region", { name: "Upcoming events" });
  await expect(upcoming.getByRole("heading", { level: 3 })).toHaveText([
    EVENTS.jam.title,
    EVENTS.social.title,
  ]);
  const social = upcoming.getByRole("article").filter({ hasText: EVENTS.social.title });
  await expect(social.getByText("Members only")).toBeVisible();
  await expect(social.getByText("Location visible to members")).toBeVisible();
  await expect(upcoming.getByRole("link", { name: /Full calendar/ })).toHaveAttribute(
    "href",
    "/events",
  );

  const posts = main.getByRole("region", { name: "News, recaps & band spotlights" });
  await expect(posts.getByRole("heading", { level: 3 })).toHaveText([
    POSTS.recap.title,
    POSTS.bandUp.title,
    POSTS.members.title,
  ]);
  await expect(posts.getByText(`The summary of ${POSTS.recap.title}.`)).toBeVisible();
  await expect(posts.getByText("Members only")).toHaveCount(2);
  await expect(posts.getByRole("link", { name: /All posts/ })).toHaveAttribute("href", "/blog");

  const sponsors = main.getByRole("region", { name: "Our sponsors" });
  await expect(sponsors.getByText(SPONSORS.current.blurb)).toBeVisible();

  const band = main.getByRole("region", { name: "Membership starts at $30 a year." });
  await expect(band.getByText(HOME_PAGE.membershipText)).toBeVisible();
  await expect(band.getByRole("link", { name: "See membership benefits" })).toHaveAttribute(
    "href",
    "/join",
  );

  // The Studio's photo, faintly behind the headline: decoration, so screen readers skip it.
  const photo = main.locator("[aria-hidden='true'] img");
  await expect(photo).toHaveCount(1);
  await expect(photo).toHaveAttribute("alt", "");
  await expect(photo).toHaveAttribute("src", /e2eHomePhoto1-1600x900\.jpg/);
});

test("a visitor gets nothing members-only from the home page", async ({ request }) => {
  const sent = await everythingSent(request, "/");

  // The members-only items are there, with only what everyone may see.
  expect(sent).toContain(EVENTS.social.title);
  expect(sent).toContain(POSTS.members.title);
  expect(sent).toContain(POSTS.bandUp.title);
  expect(sent).not.toContain(MEMBERS_ONLY_MARKER);
  expect(sent).not.toContain(`The summary of ${POSTS.members.title}`);
  expect(sent).not.toContain(`The summary of ${POSTS.bandUp.title}`);
});

test("a signed-in member sees the members-only event's venue and the posts' summaries", async ({
  page,
}, testInfo) => {
  // Active Business and Sponsor members (scripts/fixtures/members.mts) that no other test signs in
  // as: they may see the social and both members-only posts.
  await signIn(page, onPhone(testInfo) ? "russell.boyd@example.com" : "frank.delaney@example.com");
  await page.goto("/");
  const main = page.getByRole("main");

  const social = main
    .getByRole("region", { name: "Upcoming events" })
    .getByRole("article")
    .filter({ hasText: EVENTS.social.title });
  await expect(social.getByText(VENUES.secret.name)).toBeVisible();
  await expect(social.getByText("Location visible to members")).toHaveCount(0);

  const posts = main.getByRole("region", { name: "News, recaps & band spotlights" });
  await expect(posts.getByText(`The summary of ${POSTS.members.title}.`)).toBeVisible();
  await expect(posts.getByText(`The summary of ${POSTS.bandUp.title}.`)).toBeVisible();
  // So the visitor's check above would see the marker if it were sent.
  expect(await everythingSent(page.request, "/")).toContain(MEMBERS_ONLY_MARKER);
});

test("Next up sits under the headline on a phone and beside it on a computer", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const headline = await main.getByRole("heading", { level: 1 }).boundingBox();
  const nextUp = await main.getByRole("region", { name: "Next up" }).boundingBox();
  expect(headline && nextUp).toBeTruthy();

  if (onPhone(testInfo)) {
    expect(nextUp!.y).toBeGreaterThanOrEqual(headline!.y + headline!.height);
  } else {
    expect(nextUp!.x).toBeGreaterThanOrEqual(headline!.x + headline!.width);
  }
});
