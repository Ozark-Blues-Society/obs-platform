import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { blogTag } from "./support/blog";
import { expectFocusOutline } from "./support/focus-outline";
import { blockSanity } from "./support/sanity";

// The layout shell (backlog D-2): landmarks, the skip link, the header's menu at both widths, and
// the account links. The menu has only its built-in links here: CI has no Sanity project. The blog's
// link is there only while the blog is shown (decision 0041; the last test, and
// e2e/blog-hidden.spec.ts).

const BUILT_IN_LINKS = [
  ["Events", "/events"],
  ["Artist Directory", "/artists"],
  ["Classifieds", "/classifieds"],
  ["Sponsors", "/sponsors"],
  ["Donate", "/donate"],
];

const onPhone = (testInfo: TestInfo) => testInfo.project.name === "phone";

async function horizontalOverflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

// The home page's sponsor band shows logos from Sanity's image CDN (backlog P-4): keep those
// requests on the machine.
test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

test("every page has a header, a main area and a footer", async ({ page }) => {
  // The footer shows once a page's content has replaced its placeholder (see the last tests).
  for (const path of ["/", "/events", "/sign-in"]) {
    await page.goto(path);
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("contentinfo")).toBeVisible();
    await expect(
      page.getByRole("contentinfo").getByRole("navigation", { name: "Footer" }),
    ).toBeVisible();
  }
});

test("the header keeps its size while the logo loads, and from page to page", async ({
  page,
}, testInfo) => {
  // The logo's file waits until the header has been measured without it.
  let sendLogo = () => {};
  const measured = new Promise<void>((resolve) => (sendLogo = resolve));
  await page.route(/obs-logo-white/, async (route) => {
    await measured;
    await route.continue();
  });
  // The page isn't "loaded" until the logo is.
  await page.goto("/", { waitUntil: "commit" });
  const header = page.getByRole("banner");
  const logo = header.getByRole("img", { name: /^Ozark Blues Society/ });
  const heading = page.getByRole("main").getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const boxes = async () => ({
    header: await header.boundingBox(),
    logo: await logo.boundingBox(),
    heading: await heading.boundingBox(),
  });
  const logoWidth = () => logo.evaluate((image: HTMLImageElement) => image.naturalWidth);

  const before = await boxes();
  expect(await logoWidth()).toBe(0);
  expect(before.logo?.height).toBe(onPhone(testInfo) ? 104 : 128);
  sendLogo();
  await expect.poll(logoWidth).toBeGreaterThan(0);
  expect(await boxes()).toEqual(before);

  for (const path of ["/events", "/donate", "/sign-in"]) {
    await page.goto(path);
    await expect(heading).toBeVisible();
    expect(await header.boundingBox(), path).toEqual(before.header);
  }
});

// The logo's link is as high as the header, with the top of the page above it and the page's hero or
// plum band right below it.
for (const [where, path] of [
  ["the home page", "/"],
  ["a page with a page header", "/events"],
]) {
  test(`the logo shows all of its focus outline on ${where}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    const header = page.getByRole("banner");
    await expectFocusOutline(page, header.getByRole("link", { name: /^Ozark Blues Society/ }));
  });
}

test("the logo keeps its blue background in a contrast theme, light or dark", async ({ page }) => {
  // Browsers replace the site's background colors with a contrast theme's (Windows) and leave
  // pictures alone. The logo is a white picture: without its blue, a light theme hides it.
  await page.goto("/events");
  const logo = page.getByRole("banner").getByRole("img", { name: /^Ozark Blues Society/ });
  // Before its file has loaded, every photo would show plain blue.
  await logo.evaluate((image: HTMLImageElement) => image.decode());
  const withoutTheme = await logo.screenshot();

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    const looksTheSame = (await logo.screenshot()).equals(withoutTheme);
    expect(looksTheSame, `the logo looks the same in a ${colorScheme} theme`).toBe(true);
    // The alt text, which shows if the file doesn't load.
    await expect(logo).toHaveCSS("color", "rgb(255, 255, 255)");
  }
});

test("a page prints in dark words on white", async ({ page }) => {
  // Browsers print no backgrounds unless asked, so the look's light words would be pale gray.
  await page.goto("/privacy");
  const main = page.getByRole("main");
  const words = [
    main.getByRole("heading", { level: 1 }),
    main.getByText(/^This policy explains/),
    main.getByRole("link").first(),
    page.getByRole("contentinfo").getByRole("link").first(),
  ];
  await expect(words[0]).toHaveCSS("color", "rgb(255, 255, 255)");

  await page.emulateMedia({ media: "print" });
  for (const each of words) {
    await expect(each).toHaveCSS("color", "rgb(17, 23, 67)");
    await expect(each).toHaveCSS("background-color", "rgb(255, 255, 255)");
  }
});

test("the skip link is the first stop and moves focus past the header", async ({ page }) => {
  await page.goto("/");

  await page.keyboard.press("Tab");
  const skipLink = page.getByRole("link", { name: "Skip to main content" });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeInViewport();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  // The next Tab starts after the header.
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.closest("header") ?? null)).toBeNull();
});

test("on the admin screens too, the skip link is the first stop and goes past the menu", async ({
  page,
}) => {
  // The fixture administrator (scripts/fixtures/members.mts). Nothing here changes anything.
  await page.goto("/sign-in?next=%2Fadmin%2Froles");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill("avery.collins@example.com");
  await form.getByLabel("Password").fill("obs-local-dev");
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/roles$/);
  await page.goto("/admin/roles");

  await page.keyboard.press("Tab");
  const skipLink = page.getByRole("link", { name: "Skip to main content" });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeInViewport();

  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();
  await expect(main.getByRole("heading", { level: 1, name: "Roles" })).toBeVisible();
  // The next Tab starts after the admin menu.
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => document.activeElement?.closest('nav[aria-label="Admin"]') ?? null),
  ).toBeNull();
});

test("on a computer, the menu and the account links sit in the header", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "desktop layout");
  await page.goto("/");
  const header = page.getByRole("banner");

  const menu = header.getByRole("navigation", { name: "Main" });
  await expect(menu).toBeVisible();
  for (const [name, href] of BUILT_IN_LINKS) {
    await expect(menu.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  }
  await expect(header.getByRole("button", { name: "Menu" })).toBeHidden();
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  await expect(header.getByRole("link", { name: "Join" })).toHaveAttribute("href", "/join");
});

test("on a phone, the Menu button opens the menu and Escape closes it", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "phone layout");
  await page.goto("/");
  const header = page.getByRole("banner");
  const menuButton = header.getByRole("button", { name: "Menu" });
  const menu = header.getByRole("navigation", { name: "Main" });

  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();

  // Open it from the keyboard.
  await menuButton.focus();
  await page.keyboard.press("Enter");
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
  for (const [name, href] of BUILT_IN_LINKS) {
    await expect(menu.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  }
  // At phone width the account links are in the menu too.
  await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Join" })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Tab goes into the menu, Escape closes it and returns focus to the button.
  await page.keyboard.press("Tab");
  await expect(menu.getByRole("link", { name: "Events" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
  await expect(menuButton).toBeFocused();

  // A tap opens and closes it too.
  await menuButton.click();
  await expect(menu).toBeVisible();
  await menuButton.click();
  await expect(menu).toBeHidden();

  // Leaving by a link that isn't in the menu (Sign in) closes it, and coming back doesn't reopen it.
  await menuButton.click();
  await header.getByRole("link", { name: "Sign in" }).click();
  const signInForm = page.getByRole("region", { name: "Sign in with a password" });
  await expect(signInForm).toBeVisible();
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await page.goBack();
  // The URL changes before the page does: wait until the sign-in page is hidden again.
  await expect(signInForm).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
});

test("a signed-in member sees My Account instead of Sign in and Join", async ({
  page,
}, testInfo) => {
  // A fixture member (scripts/fixtures/members.mts) that no other test signs in as.
  const email = onPhone(testInfo) ? "pat.walsh@example.com" : "chris.price@example.com";
  await page.goto("/sign-in");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill("obs-local-dev");
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);

  await page.goto("/");
  const header = page.getByRole("banner");
  if (onPhone(testInfo)) {
    await header.getByRole("button", { name: "Menu" }).click();
  }
  await expect(header.getByRole("link", { name: "My Account" })).toHaveAttribute(
    "href",
    "/account",
  );
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Join" })).toHaveCount(0);
});

test("after a move to another page, the footer comes back with the content", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const header = page.getByRole("banner");
  if (onPhone(testInfo)) {
    await header.getByRole("button", { name: "Menu" }).click();
  }
  await header.getByRole("link", { name: "Events", exact: true }).click();

  // The month's name comes with the content, after the placeholder (see the next tests).
  await expect(page.getByRole("heading", { level: 2, name: "Coming up" })).toBeVisible();
  await expect(page.getByRole("main").getByText(/^Loading/)).toHaveCount(0);
  await expect(page.getByRole("contentinfo")).toBeVisible();
});

// Pages whose content loads at request time show a placeholder first, and the content streams into
// its place. With JavaScript off, React never swaps it in, so the placeholder stays on the page.
// The footer must stay hidden meanwhile: it sits at the bottom of the screen when a page is short,
// so the content arriving would push it down on screen, a layout shift of 0.47 on a phone (backlog
// Q-2, docs/performance.md).
test.describe("while a page's content loads", () => {
  test.use({ javaScriptEnabled: false });

  for (const path of ["/", "/events", "/blog"]) {
    test(`the footer waits for the content on ${path}${blogTag(path)}`, async ({ page }) => {
      await page.goto(path);

      await expect(page.getByRole("main").getByText(/^Loading/)).toBeVisible();
      await expect(page.getByRole("contentinfo")).toBeHidden();
    });
  }
});

test("the header and the footer link to the blog, after Events @blog-shown", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const header = page.getByRole("banner");
  if (onPhone(testInfo)) {
    await header.getByRole("button", { name: "Menu" }).click();
  }
  const menu = header.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link").nth(1)).toHaveText("Blog");
  const footer = page.getByRole("contentinfo").getByRole("navigation", { name: "Footer" });
  await expect(footer.getByRole("link").nth(1)).toHaveText("Blog");

  await menu.getByRole("link", { name: "Blog", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The Blog" })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});
