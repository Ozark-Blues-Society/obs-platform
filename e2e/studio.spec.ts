import { expect, test } from "@playwright/test";
import { blockSanity } from "./support/sanity";

test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

test("the Content Studio loads at /studio and contacts the configured Sanity project", async ({
  page,
}) => {
  // The Studio's first call asks Sanity who is signed in to the project (placeholder in CI).
  const projectCall = page.waitForRequest(/^https:\/\/[a-z0-9-]+\.api\.sanity\.io\/.*\/users\/me/);
  await page.goto("/studio");
  await projectCall;

  await expect(page).toHaveTitle("Content Studio | Ozark Blues Society");
  // The Studio draws its own screen, not a blank or error page. Here it's the one for Sanity being
  // unreachable, since the test blocks Sanity.
  await expect(page.getByRole("dialog", { name: "Network error" })).toBeVisible();
});

test("the Studio isn't in the site's look", async ({ page }) => {
  // The site is dark (decision 0042), and the Studio's page has the same stylesheet. Where the Studio
  // sets nothing itself, its text stays dark and its links blue, for its light background.
  await page.goto("/studio");
  await expect(page.getByRole("dialog", { name: "Network error" })).toBeVisible();
  const look = await page.locator("#sanity").evaluate((studio) => {
    const link = Object.assign(document.createElement("a"), { href: "#", textContent: "A link" });
    const text = Object.assign(document.createElement("p"), { textContent: "Some text" });
    studio.append(text, link);
    return {
      text: getComputedStyle(text).color,
      link: getComputedStyle(link).color,
      dark: getComputedStyle(document.documentElement).colorScheme === "dark",
    };
  });
  expect(look).toEqual({ text: "rgb(24, 24, 24)", link: "rgb(31, 82, 136)", dark: false });
});

test("search engines are asked not to index the Studio", async ({ page }) => {
  await page.goto("/studio");

  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
});
