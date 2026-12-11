import { expect, test } from "@playwright/test";
import { blockSanity } from "./support/sanity";

// Contact, the privacy policy, the terms of use and the 404 page (backlog P-7). The e2e fixtures'
// Site settings hold no contact details, so Contact shows its placeholder here; the unit tests
// (components/contact/contact-details.test.tsx) cover the details themselves.

test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

const PAGES = [
  { link: "Contact", path: "/contact", heading: "Contact us", title: "Contact" },
  { link: "Privacy policy", path: "/privacy", heading: "Privacy policy", title: "Privacy policy" },
  { link: "Terms of use", path: "/terms", heading: "Terms of use", title: "Terms of use" },
];

test("the footer of every page links to Contact and the legal pages", async ({ page }) => {
  for (const { link, path, heading, title } of PAGES) {
    await page.goto("/events");
    await page.getByRole("contentinfo").getByRole("link", { name: link, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page).toHaveTitle(`${title} · Ozark Blues Society`);
  }
});

test("Contact holds a marked placeholder until the Society's details are in the Studio", async ({
  page,
}) => {
  await page.goto("/contact");

  const details = page.getByRole("region", { name: "Reach the Society" });
  await expect(details.getByText("Placeholder")).toBeVisible();
  await expect(details.getByText(/mailing address appear here/)).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Answers on this site" }).getByRole("link", {
      name: "Membership",
    }),
  ).toHaveAttribute("href", "/join");
});

for (const { path, heading } of PAGES.slice(1)) {
  test(`the ${heading.toLowerCase()} says it's template text for the Society to review`, async ({
    page,
  }) => {
    await page.goto(path);

    await expect(page.getByText("For client review")).toBeVisible();
    await expect(page.getByText(/^This is template text\./)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Questions" })).toBeVisible();
  });
}

test("an address with no page shows the 404 page, in the site's header and footer", async ({
  page,
  request,
}) => {
  // One part: the Studio pages' route answers, finds no page and streams the 404 page, so its
  // status is already 200 by then, and Next.js adds noindex instead. More parts: no route answers,
  // so the status says 404.
  for (const [path, status] of [
    ["/e2e-no-such-page", 200],
    ["/e2e-no-such-section/no-such-page", 404],
  ] as const) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(status);

    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expect(page.getByText("This page could not be found.")).toBeVisible();
    await expect(page).toHaveTitle("Page not found · Ozark Blues Society");
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("contentinfo")).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("link", { name: "Contact the Society" }),
    ).toHaveAttribute("href", "/contact");
    expect(await (await request.get(path)).text()).toContain(
      '<meta name="robots" content="noindex"/>',
    );
  }
});

test("a post, event or listing that doesn't exist says so in the tab's title too", async ({
  page,
}) => {
  // Each of these routes finds nothing and shows the 404 page; their titles come from their own
  // generateMetadata, which says "Page not found" too (backlog Q-1, finding A8).
  for (const path of [
    "/blog/e2e-no-such-post",
    "/events/e2e-no-such-event",
    "/classifieds/00000000-0000-4000-8000-00000000dead", // a listing id no listing has
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: "Page not found" }),
      path,
    ).toBeVisible();
    await expect(page, path).toHaveTitle("Page not found · Ozark Blues Society");
  }
});
