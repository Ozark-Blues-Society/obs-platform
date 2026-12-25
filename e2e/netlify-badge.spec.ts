import { expect, test, type Page } from "@playwright/test";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { blockSanity } from "./support/sanity";

// On the production deploy, Netlify's free plan adds its badge to the bottom right corner of every
// page, on top of everything else. It stays (decision 0038), so the pages leave room for it where
// nobody can scroll out from under it: at the bottom of the Studio, which fills the window, and at
// the end of every other page. Only that deploy has the badge: here a stand-in of the same size, in
// the same place, does its part.
const BADGE = { width: 194, height: 64 }; // measured, not what the site's CSS says

async function addBadge(page: Page) {
  await page.evaluate(({ width, height }) => {
    const badge = document.createElement("iframe");
    badge.id = "nl-badge-frame";
    badge.title = "Powered by Netlify";
    badge.style.cssText = `position: fixed; right: 0; bottom: 0; z-index: 2147483645; border: 0; width: ${width}px; height: ${height}px`;
    document.body.append(badge);
  }, BADGE);
}

/**
 * The space left under the Studio's box, which next-sanity draws, and under a dialog in it. The
 * Studio needs a Sanity project to show its own dialogs and its Publish button, so an empty box
 * stands in for the dialog, fixed to the window's edges as the Studio's menu and dialogs are on a
 * phone.
 */
async function spaceBelowTheStudio(page: Page) {
  return page.evaluate(() => {
    const studio = document.getElementById("sanity")!;
    const dialog = document.createElement("div");
    dialog.style.cssText = "position: fixed; inset: 0";
    studio.append(dialog);
    const spaceBelow = (el: Element) => window.innerHeight - el.getBoundingClientRect().bottom;
    const space = { studio: spaceBelow(studio), dialog: spaceBelow(dialog) };
    dialog.remove();
    return space;
  });
}

/**
 * Scrolls to the end of the page and lists the links, form controls and lines of text that are still
 * as low as the badge.
 */
async function asLowAsTheBadge(page: Page): Promise<string[]> {
  await expect(page.getByRole("main")).not.toContainText(/Loading[\w ]*…/);
  return page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    const badgeTop = document.getElementById("nl-badge-frame")!.getBoundingClientRect().top;
    const holdsText = (el: Element) =>
      [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim());
    return [...document.querySelectorAll("main *, footer *")]
      .filter((el) => el.matches("a, button, input, select, textarea, iframe") || holdsText(el))
      .filter((el) => el.checkVisibility() && el.getBoundingClientRect().bottom > badgeTop)
      .map((el) => `${el.localName}: ${el.textContent?.trim().slice(0, 40)}`);
  });
}

test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

test("the Studio ends above the badge, and so does what it fixes to the window", async ({
  page,
}) => {
  await page.goto("/studio");
  await expect(page.locator("#sanity")).toBeVisible();
  // Without the badge, the Studio has the whole window.
  expect(await spaceBelowTheStudio(page)).toEqual({ studio: 0, dialog: 0 });

  await addBadge(page);
  expect(await spaceBelowTheStudio(page)).toEqual({ studio: BADGE.height, dialog: BADGE.height });
});

test("the end of the site's pages is clear of the badge", async ({ page }) => {
  // The footer is the same on every page: a long one, and one that fits a computer's window.
  for (const path of ["/", "/sign-in"]) {
    await page.goto(path);
    await addBadge(page);
    await expect(page.getByRole("contentinfo")).toBeVisible();
    expect(await asLowAsTheBadge(page), path).toEqual([]);
  }
});

test("the end of the admin screens is clear of the badge", async ({ page }) => {
  // The fixture administrator (scripts/fixtures/members.mts). Nothing here changes anything.
  await page.goto("/sign-in?next=%2Fadmin%2Froles");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill("avery.collins@example.com");
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/roles$/);

  for (const [path, heading] of [
    ["/admin/roles", "Roles"],
    ["/admin/files", "Members-only files"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await addBadge(page);
    expect(await asLowAsTheBadge(page), path).toEqual([]);
  }
});
