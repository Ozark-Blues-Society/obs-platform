import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { DIRECTED_VENUES, DIRECTORY } from "./fixtures/sanity-content.mts";
import { linkVenue, unlinkVenues } from "./support/supabase-roles";

// The Roles screen's Venue directors section (backlog V-2, decision 0030) against the local
// Supabase stack and the e2e stand-in for Sanity (e2e/fixtures/sanity-content.mts), with the
// synthetic fixture members (scripts/fixtures/members.mts), who all share this password locally.
// The seed links one member to a venue (scripts/fixtures/venue-directors.mts), which no test here
// removes. Each test links members of its own, a different one in each browser project so the two
// can run side by side, and only that test's hooks remove their links.
const PASSWORD = "obs-local-dev";
const ADMINISTRATOR = { admin: "avery.collins@example.com", password: PASSWORD };
const MEMBERSHIP_MANAGER = "jordan.ellis@example.com";
const SEEDED_DIRECTOR = "Grace Holloway";

type Member = { email: string; name: string };
type Project = "desktop" | "phone";
/** Active Sponsor members, whom a test links to a venue on the screen. */
const NEW_DIRECTOR: Record<Project, Member> = {
  desktop: { email: "elaine.foster@example.com", name: "Elaine Foster" },
  phone: { email: "curtis.bell@example.com", name: "Curtis Bell" },
};
/** Members whose membership has lapsed, whom a test links to a venue that's no longer published. */
const LAPSED_DIRECTOR: Record<Project, Member> = {
  desktop: { email: "howard.keene@example.com", name: "Howard Keene" },
  phone: { email: "wes.turner@example.com", name: "Wes Turner" },
};

const VENUE_DIRECTOR_INTRO =
  "A venue director adds events at their venue from My Account, and an editor reviews each one " +
  "before it goes live. Directors need an active Business or Sponsor membership.";
const CANT_DIRECT =
  "Can't add events at the moment: their membership isn't an active Business or Sponsor membership.";
const UNPUBLISHED = "Not published any more, so this link does nothing.";

function projectOf(testInfo: TestInfo): Project {
  return testInfo.project.name as Project;
}

async function signInTo(page: Page, path: string, email: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(path)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
}

function section(page: Page) {
  return page.getByRole("region", { name: "Venue directors" });
}

/** A director's entry in the list: their name and address, and their venues. */
function directorEntry(page: Page, name: string) {
  return section(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("list", { name: `Venues ${name} directs` }) });
}

function venuesOf(page: Page, name: string) {
  return section(page).getByRole("list", { name: `Venues ${name} directs` });
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "pixels the page is wider than the screen").toBeLessThanOrEqual(0);
}

test("staff who aren't administrators don't see the venue directors", async ({ page }) => {
  await signInTo(page, "/admin/roles", MEMBERSHIP_MANAGER);

  const main = page.getByRole("main");
  await expect(main).toContainText("Only administrators can give and remove roles.");
  await expect(section(page)).toHaveCount(0);
  await expect(main.getByText("Venue directors")).toHaveCount(0);
  await expect(main.getByText(SEEDED_DIRECTOR)).toHaveCount(0);
  await expect(main.getByLabel("Venue", { exact: true })).toHaveCount(0);
});

test.describe("an administrator links a member", () => {
  // Before, in case an earlier run stopped halfway, and after. Only this test may have these hooks.
  test.beforeEach(async ({ request }, testInfo) => {
    await unlinkVenues(request, ADMINISTRATOR, NEW_DIRECTOR[projectOf(testInfo)].email);
  });
  test.afterEach(async ({ request }, testInfo) => {
    await unlinkVenues(request, ADMINISTRATOR, NEW_DIRECTOR[projectOf(testInfo)].email);
  });

  test("to a venue, and removes the link again", async ({ page }, testInfo) => {
    const member = NEW_DIRECTOR[projectOf(testInfo)];
    const venue = DIRECTORY.venues.jukeJoint;
    await signInTo(page, "/admin/roles", ADMINISTRATOR.admin);

    const directors = section(page);
    await expect(directors.getByRole("heading", { level: 2 })).toHaveText("Venue directors");
    await expect(directors).toContainText(VENUE_DIRECTOR_INTRO);
    // The seed's director, at the fixture venue the stand-in publishes.
    await expect(venuesOf(page, SEEDED_DIRECTOR)).toContainText(DIRECTED_VENUES.seeded.name);
    await expect(directorEntry(page, SEEDED_DIRECTOR)).toContainText(
      DIRECTED_VENUES.seeded.director,
    );
    await expect(directorEntry(page, SEEDED_DIRECTOR)).not.toContainText(UNPUBLISHED);
    await expect(directorEntry(page, SEEDED_DIRECTOR)).not.toContainText(CANT_DIRECT);
    await expect(directorEntry(page, member.name)).toHaveCount(0);

    // The published venues only: not the one whose draft is all that's left.
    // Exactly: each director's list of venues is labelled too.
    const venueField = directors.getByLabel("Venue", { exact: true });
    await expect(venueField.getByRole("option", { name: venue })).toHaveCount(1);
    await expect(venueField.getByRole("option", { name: DIRECTED_VENUES.seeded.name })).toHaveCount(
      1,
    );
    await expect(
      venueField.getByRole("option", { name: DIRECTED_VENUES.unpublished.name }),
    ).toHaveCount(0);

    const email = directors.getByLabel("Email address");
    const add = directors.getByRole("button", { name: "Add director" });

    // No venue chosen.
    await email.fill(member.email);
    await add.click();
    await expect(venueField).toHaveAccessibleDescription(/Choose a venue\.$/);
    await expect(venueField).toHaveAttribute("aria-invalid", "true");

    // An address no account uses.
    await email.fill("nobody.at.all@example.com");
    await venueField.selectOption({ label: venue });
    await add.click();
    await expect(email).toHaveAccessibleDescription(/No account uses that email address\./);
    await expect(venueField).toHaveValue(/.+/);

    await email.fill(member.email.toUpperCase());
    await add.click();
    await expect(directors.getByRole("status").first()).toHaveText(
      `${member.name} now directs ${venue}.`,
    );
    await expect(venuesOf(page, member.name)).toHaveText(`${venue}Remove`);
    await expect(directorEntry(page, member.name)).toContainText(member.email);
    await expect(directorEntry(page, member.name)).not.toContainText(CANT_DIRECT);
    await expect(email).toHaveValue("");

    // Once is enough.
    await email.fill(member.email);
    await venueField.selectOption({ label: venue });
    await add.click();
    await expect(directors.getByRole("alert")).toHaveText(
      `${member.name} already directs ${venue}.`,
    );
    await expect(venuesOf(page, member.name).getByRole("listitem")).toHaveCount(1);

    await page.reload();
    await expect(venuesOf(page, member.name)).toHaveText(`${venue}Remove`);
    await expectNoSidewaysScroll(page);

    await directors
      .getByRole("button", { name: `Remove ${member.name} as director of ${venue}` })
      .click();
    await expect(directors.getByRole("status").last()).toHaveText(
      `${member.name} no longer directs ${venue}.`,
    );
    await expect(directorEntry(page, member.name)).toHaveCount(0);
    // The seed's director is still there.
    await expect(venuesOf(page, SEEDED_DIRECTOR)).toContainText(DIRECTED_VENUES.seeded.name);
  });
});

test.describe("a link to a venue that's no longer published", () => {
  // Before, in case an earlier run stopped halfway, and after. Only this test may have these hooks.
  test.beforeEach(async ({ request }, testInfo) => {
    const member = LAPSED_DIRECTOR[projectOf(testInfo)];
    await unlinkVenues(request, ADMINISTRATOR, member.email);
    // Made through the Data API: the screen links only published venues.
    await linkVenue(request, ADMINISTRATOR, member.email, DIRECTED_VENUES.unpublished.id);
  });
  test.afterEach(async ({ request }, testInfo) => {
    await unlinkVenues(request, ADMINISTRATOR, LAPSED_DIRECTOR[projectOf(testInfo)].email);
  });

  test("says so, and can be removed", async ({ page }, testInfo) => {
    const member = LAPSED_DIRECTOR[projectOf(testInfo)];
    const venue = DIRECTED_VENUES.unpublished.name;
    await signInTo(page, "/admin/roles", ADMINISTRATOR.admin);

    const entry = directorEntry(page, member.name);
    // The name from the draft an editor left, and why the link does nothing: the venue, and the
    // lapsed membership.
    await expect(venuesOf(page, member.name)).toHaveText(`${venue}Remove${UNPUBLISHED}`);
    await expect(entry).toContainText(CANT_DIRECT);
    await expectNoSidewaysScroll(page);

    await section(page)
      .getByRole("button", { name: `Remove ${member.name} as director of ${venue}` })
      .click();
    await expect(section(page).getByRole("status").last()).toHaveText(
      `${member.name} no longer directs ${venue}.`,
    );
    await expect(entry).toHaveCount(0);
  });
});
