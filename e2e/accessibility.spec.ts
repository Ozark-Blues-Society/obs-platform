import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import {
  ABOUT_PAGE,
  DIRECTED_VENUES,
  JUKE_JOINT,
  PAGES,
  POSTS,
} from "./fixtures/sanity-content.mts";
import { EVENTS, VENUES } from "./fixtures/sanity-events.mts";
import { CONTACT_DETAILS } from "./fixtures/sanity-site-settings.mts";
import { BLOG_SHOWN } from "./support/blog";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { blockSanity, openSharedPreviewLink } from "./support/sanity";

// The accessibility pass (backlog Q-1): axe-core on the key pages, as a visitor, as members and as
// staff, at both widths (the desktop and phone projects). The scope asks for WCAG 2.1 AA, so a test
// fails on any violation of a WCAG 2.0 or 2.1 level A or AA rule, and on a serious or critical
// violation of axe's best practices; other best-practice findings go in the test's annotations.
// docs/accessibility-review.md records what axe can't check (keyboard, screen readers, zoom, text
// over photos) and how it was checked. A new page belongs in one of the lists below.
//
// The pages read the e2e stand-in for Sanity (fixtures/*.mts) and the local stack's fixture members
// (scripts/fixtures/members.mts), and change nothing.

const WCAG_A_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

const INDIVIDUAL = "casey.brooks@example.com";
const ARTIST = "tasha.moore@example.com";
const DIRECTOR = DIRECTED_VENUES.seeded.director;
const LAPSED = "lena.park@example.com";
const ADMIN = "avery.collins@example.com";

/** Where a venue's director adds an event at their venue (backlog V-4). */
const NEW_VENUE_EVENT = `/account/venues/${DIRECTED_VENUES.seeded.id}/events/new`;

/** What a visitor can open. Each page is checked after its streamed parts are in. */
const VISITOR_PAGES = [
  "/",
  "/events",
  "/events?view=list",
  `/events/${EVENTS.concert.slug}`,
  `/events/${EVENTS.social.slug}`, // members only: locked
  "/sponsors",
  "/join",
  "/join/thanks",
  "/donate",
  "/sign-in",
  "/artists",
  "/classifieds",
  "/classifieds?category=member-connect", // members only: locked
  "/classifieds/no-such-listing", // the 404 page of a listing that isn't there, or is for members
  `/${PAGES.standard.slug}`,
  `/${PAGES.spotlight.slug}`,
  `/${PAGES.members.slug}`, // locked
  `/${PAGES.venues.slug}`, // the venue directory: locked, on a page for everyone
  `/venues/${VENUES.open.slug}`, // a venue's page, with its events
  `/venues/${JUKE_JOINT.slug}`, // and with none coming up
  `/${ABOUT_PAGE.slug}`,
  "/contact",
  "/privacy",
  "/terms",
  "/no-such-page", // the 404 page, for a page that doesn't exist
  "/no-such-section/no-such-page", // and for an address no route answers
];

/** What members see that a visitor doesn't, by who's signed in. */
const MEMBER_PAGES: Record<string, string[]> = {
  [INDIVIDUAL]: [
    "/account",
    "/account/email",
    "/account/password",
    "/account/listings",
    "/account/listings/new",
    `/${PAGES.venues.slug}`,
    `/venues/${JUKE_JOINT.slug}`, // with the directory's notes
    "/classifieds?category=member-connect",
  ],
  [ARTIST]: ["/account", "/account/artist-listing", "/account/gigs/new"],
  [DIRECTOR]: ["/account", NEW_VENUE_EVENT], // with the venue's card
  [LAPSED]: ["/account"],
};

const ADMIN_PAGES = [
  "/admin/members",
  "/admin/members/00000000-0000-4000-8100-000000000004", // Casey Brooks
  "/admin/members/00000000-0000-4000-8000-00000000dead", // no such member: the admin's 404 page
  "/admin/payments",
  "/admin/roles",
  "/admin/files",
  "/admin/classifieds",
  "/admin/artists",
];

/** What each of them sees with the blog shown (decision 0041), in that run (e2e/support/blog.ts). */
const BLOG_PAGES: Record<string, string[]> = {
  "a visitor": [
    "/", // with the latest posts
    "/blog",
    `/blog/${POSTS.public.slug}`,
    `/blog/${POSTS.someLevels.slug}`, // locked
  ],
  [INDIVIDUAL]: [`/blog/${POSTS.someLevels.slug}`], // locked: for other levels
  [LAPSED]: [`/blog/${POSTS.members.slug}`], // locked: renew
  [ADMIN]: ["/admin/digest"],
};

/**
 * Beyond WCAG 2.1, which page zoom meets: some people set their browser's text size to twice the
 * default. On a phone, these pages still show all their text, without sideways scrolling: in
 * Figtree, and in the fallback font. A page keeps its fallback font when Figtree comes late
 * (app/layout.tsx), and on many devices the fallback is wider than Figtree: on CI's Ubuntu, DejaVu
 * Sans (op-3ad.15).
 */
const TWICE_THE_TEXT_SIZE: Record<string, string[]> = {
  visitor: [
    "/",
    "/events",
    "/events?view=list",
    "/artists",
    "/sponsors",
    "/join",
    "/donate",
    "/contact",
  ],
  "a visitor": ["/"], // the home page's latest posts, with the blog shown
  [INDIVIDUAL]: ["/account"],
  [ARTIST]: ["/account/artist-listing", "/account/gigs/new"],
  [DIRECTOR]: ["/account", NEW_VENUE_EVENT],
  [ADMIN]: ["/admin/members", "/admin/artists", "/admin/classifieds"],
};

/** The web fonts' files (next/font serves Figtree and Besley from this site). */
const FONT_FILES = /\/_next\/static\/media\/[^/]+\.woff2$/;

type Finding = { where: string; rule: string; impact: string; help: string; targets: string[] };

// The photos, covers and logos are on Sanity's image CDN: keep those requests on the machine.
test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

/**
 * Runs axe on the page as it is now, after its streamed parts are in, and returns the violations
 * that fail the test. The rest go in the test's annotations.
 */
async function check(page: Page, where: string, testInfo: TestInfo): Promise<Finding[]> {
  await settled(page);
  // Next.js's own error overlay, in `pnpm dev` only, isn't the site's.
  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_A_AA, "best-practice"])
    .exclude("nextjs-portal")
    .analyze();
  const failures: Finding[] = [];
  for (const violation of results.violations) {
    const finding = {
      where,
      rule: violation.id,
      impact: violation.impact ?? "unknown",
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    };
    const wcag = violation.tags.some((tag) => WCAG_A_AA.includes(tag));
    if (wcag || finding.impact === "serious" || finding.impact === "critical") {
      failures.push(finding);
    } else {
      testInfo.annotations.push({ type: "axe best practice", description: describe([finding]) });
    }
  }
  return failures;
}

/** Waits for the page's streamed parts, whose Suspense fallbacks say "Loading…" and the like. */
async function settled(page: Page) {
  const main = page.getByRole("main");
  await expect(main).toBeVisible();
  await expect(main).not.toContainText(/Loading[\w ]*…/, { timeout: 15_000 });
}

function describe(findings: Finding[]): string {
  return findings
    .map(
      (f) =>
        `${f.where}: ${f.rule} (${f.impact}) ${f.help}\n    ${f.targets.slice(0, 5).join("\n    ")}`,
    )
    .join("\n");
}

/** The browser's text size: as it comes, or set to twice that (see TWICE_THE_TEXT_SIZE). */
const TEXT_SIZES = ["the normal text size", "twice the text size"] as const;
type TextSize = (typeof TEXT_SIZES)[number];

/**
 * At this text size, the text a phone can't show: past the screen's edge, or past the edge of a box
 * that cuts off what doesn't fit. Text in a box that scrolls sideways, such as the admin tables, can
 * be scrolled to. Text hidden from screen readers counts when it shows, such as the calendar's
 * weekday names. Text that doesn't show is left out: hidden text, and text in a box 1px wide and
 * 1px high that cuts it off (sr-only at any width, and the forms' hidden fields). A box squeezed to
 * no width but a line high still cuts its text off, so that text counts.
 */
async function cutOff(page: Page, where: string, size: TextSize): Promise<Finding[]> {
  const fontSize = size === "twice the text size" ? "200%" : "";
  await page.evaluate((value) => (document.documentElement.style.fontSize = value), fontSize);
  const found = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const cut: string[] = [];
    const overflow = document.documentElement.scrollWidth - width;
    if (overflow > 0) cut.push(`the page scrolls sideways by ${overflow}px`);
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      const words = text.textContent?.trim();
      if (!words || !text.parentElement?.checkVisibility({ visibilityProperty: true })) continue;
      let [left, right] = [0, width];
      let scrolls = false;
      let unseen = false;
      for (
        let box: HTMLElement | null = text.parentElement;
        box && box !== document.body;
        box = box.parentElement
      ) {
        const overflowX = getComputedStyle(box).overflowX;
        scrolls ||= overflowX === "auto" || overflowX === "scroll";
        if (overflowX === "hidden" || overflowX === "clip") {
          const edges = box.getBoundingClientRect();
          unseen ||= edges.width <= 1 && edges.height <= 1;
          [left, right] = [Math.max(left, edges.left), Math.min(right, edges.right)];
        }
      }
      if (scrolls || unseen) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = [...range.getClientRects()].filter((line) => line.width > 0);
      if (lines.some((line) => line.left < left - 1 || line.right > right + 1)) {
        cut.push(`"${words.slice(0, 50)}" is cut off`);
      }
    }
    return cut;
  });
  await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  return found.map((help) => ({
    where: `${where} at ${size}`,
    rule: "text-cut-off",
    impact: size === "twice the text size" ? "beyond WCAG" : "reflow",
    help,
    targets: [],
  }));
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

/** Checks each page, and on a phone, the ones that fit twice the text size (who: see above). */
async function checkPages(
  page: Page,
  paths: string[],
  who: string,
  testInfo: TestInfo,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (const path of paths) {
    await test.step(path, async () => {
      await page.goto(path);
      findings.push(...(await check(page, path, testInfo)));
    });
  }
  if (testInfo.project.name === "phone") {
    for (const path of TWICE_THE_TEXT_SIZE[who] ?? []) {
      await test.step(`${path} at twice the text size`, async () => {
        await page.goto(path);
        await settled(page);
        findings.push(...(await cutOff(page, path, "twice the text size")));
      });
    }
    // The same pages without the web fonts, in the fallback font.
    await page.route(FONT_FILES, (route) => route.abort());
    for (const path of TWICE_THE_TEXT_SIZE[who] ?? []) {
      await test.step(`${path} at twice the text size, in the fallback font`, async () => {
        await page.goto(path);
        await settled(page);
        const where = `${path} in the fallback font`;
        findings.push(...(await cutOff(page, where, "twice the text size")));
      });
    }
    await page.unroute(FONT_FILES);
  }
  return findings;
}

test("a visitor's pages", async ({ page }, testInfo) => {
  // By far the longest list: 14 to 23 s in CI, and over the usual limit of 30 s on a busy machine.
  test.slow();
  const findings = await checkPages(page, VISITOR_PAGES, "visitor", testInfo);

  await test.step("a listing", async () => {
    // Whichever listing the seed made live first (scripts/fixtures/listings.mts).
    await page.goto("/classifieds");
    const listing = page.getByRole("main").locator('a[href^="/classifieds/"]').first();
    const path = (await listing.getAttribute("href"))!;
    await page.goto(path);
    findings.push(...(await check(page, path, testInfo)));
  });

  expect(findings, describe(findings)).toEqual([]);
});

test("a visitor's menu, dialog and error message", async ({ page }, testInfo) => {
  const findings: Finding[] = [];

  if (testInfo.project.name === "phone") {
    await test.step("the phone menu, open", async () => {
      await page.goto("/");
      await page.getByRole("banner").getByRole("button", { name: "Menu" }).click();
      await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
      findings.push(...(await check(page, "/ with the menu open", testInfo)));
    });
  }

  await test.step("the classifieds' Post a listing dialog", async () => {
    await page.goto("/classifieds");
    await page.getByRole("link", { name: "Post a listing" }).click();
    await expect(page.getByRole("dialog", { name: "Posting is a member benefit" })).toBeVisible();
    findings.push(...(await check(page, "/classifieds with its dialog open", testInfo)));
  });

  await test.step("a sign-in that fails", async () => {
    await page.goto("/sign-in");
    const form = page.getByRole("region", { name: "Sign in with a password" });
    await form.getByLabel("Email address").fill(INDIVIDUAL);
    await form.getByLabel("Password").fill("not-the-password");
    await form.getByRole("button", { name: "Sign in" }).click();
    await expect(form.getByRole("alert")).toBeVisible();
    findings.push(...(await check(page, "/sign-in after a wrong password", testInfo)));
  });

  expect(findings, describe(findings)).toEqual([]);
});

test("the footer with the Society's contact details, in a preview", async ({ page }, testInfo) => {
  // Visitors' pages have none: the fixtures' Site settings leave them out, so Contact shows its
  // placeholder (e2e/site-info-pages.spec.ts). A preview shows the fixtures' draft, whose email
  // address is too long for a phone's line (finding A9 in docs/accessibility-review.md). Contact
  // shows the details twice: in the page itself, and in the footer, as every page does.
  const { email, phone, mailingAddress } = CONTACT_DETAILS;
  const footer = page.getByRole("contentinfo");
  // In a preview, the details stream in after the page's shell: wait for both copies.
  const loaded = async () => {
    await expect(footer.getByRole("link", { name: email })).toHaveAttribute(
      "href",
      `mailto:${email}`,
    );
    await expect(page.getByRole("main").getByRole("link", { name: email })).toBeVisible();
    await settled(page);
  };
  await openSharedPreviewLink(page, "/contact");
  await loaded();
  await expect(footer.getByRole("link", { name: phone })).toBeVisible();
  await expect(footer.getByText(mailingAddress.split("\n")[0])).toBeVisible();
  const findings = await check(page, "/contact in a preview", testInfo);

  if (testInfo.project.name === "phone") {
    for (const size of TEXT_SIZES) {
      findings.push(...(await cutOff(page, "/contact in a preview", size)));
    }
    // Again in the fallback font, as for the pages in TWICE_THE_TEXT_SIZE.
    await page.route(FONT_FILES, (route) => route.abort());
    await page.reload();
    await loaded();
    for (const size of TEXT_SIZES) {
      findings.push(...(await cutOff(page, "/contact in a preview, in the fallback font", size)));
    }
    await page.unroute(FONT_FILES);
  }
  expect(findings, describe(findings)).toEqual([]);
});

for (const [email, paths] of Object.entries(MEMBER_PAGES)) {
  test(`what ${email} sees`, async ({ page }, testInfo) => {
    await signIn(page, email);
    const findings = await checkPages(page, paths, email, testInfo);
    expect(findings, describe(findings)).toEqual([]);
  });
}

for (const [who, paths] of Object.entries(BLOG_PAGES)) {
  test(`what ${who} sees of the blog ${BLOG_SHOWN}`, async ({ page }, testInfo) => {
    if (who !== "a visitor") await signIn(page, who);
    const twice = who === "a visitor" ? who : ""; // the members' other pages are checked above
    const findings = await checkPages(page, paths, twice, testInfo);
    expect(findings, describe(findings)).toEqual([]);
  });
}

test("the admin screens", async ({ page }, testInfo) => {
  await signIn(page, ADMIN);
  const findings = await checkPages(page, ADMIN_PAGES, ADMIN, testInfo);
  expect(findings, describe(findings)).toEqual([]);
});
