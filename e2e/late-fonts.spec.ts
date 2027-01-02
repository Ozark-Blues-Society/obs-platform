import { expect, test, type Page, type Response } from "@playwright/test";
import { blogTag } from "./support/blog";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { blockSanity } from "./support/sanity";

// On a slow first visit the web fonts can arrive after the page is on screen (bug op-3ad.15).
// Swapping the text's font in then re-wrapped it and moved what was below it. The font, Figtree, is
// "optional" now (app/layout.tsx), so the page keeps the font it first showed. The first tests hold
// the font files back until the page is on screen, then check that the body text kept its font, and
// add up what moved, as Core Web Vitals counts it (layout shifts without recent input; 0.1 or less
// is good).
// How far a swap moves a page depends on the machine's fallback font (docs/performance.md): on the
// factory server, which has no Arial, the old code moved /events 0.276 on the 390px phone and /
// 0.116 at 412px. On CI, whose fallback is DejaVu Sans, it hardly moved them, but the body text
// still changed font. The last tests check that on a normal load the text is in Figtree.

/** How long the font files are held back: well after the page's first paint. */
const HOLD_MS = 2_000;

type Shift = { value: number; hadRecentInput: boolean };

/**
 * The fonts the browser used for the text in the first element `selector` matches. It names Figtree's
 * file, which holds every weight, after the lightest: "Figtree Light".
 */
async function fontsUsed(page: Page, selector: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    return fonts.map((font) => font.familyName.replace(/ Light$/, ""));
  } finally {
    await cdp.detach();
  }
}

const WIDTHS = [
  // The phone project's iPhone 13, the Definition of done's width.
  { label: "a 390px phone", viewport: { width: 390, height: 664 }, deviceScaleFactor: 3 },
  // Lighthouse's phone (docs/performance.md).
  { label: "a 412px phone", viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75 },
];

for (const { label, viewport, deviceScaleFactor } of WIDTHS) {
  test.describe(`on ${label}`, () => {
    test.use({ viewport, deviceScaleFactor });

    for (const path of ["/", "/events", "/blog"]) {
      test(`${path} doesn't change font or move when the fonts arrive late${blogTag(path)}`, async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== "phone", "Phone widths only");
        // The pages show photos and sponsor logos from Sanity's image CDN: keep those requests on
        // the machine.
        await blockSanity(page);
        await page.addInitScript(() => {
          const shifts: Shift[] = [];
          const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) shifts.push(entry as unknown as Shift);
          });
          observer.observe({ type: "layout-shift", buffered: true });
          Object.assign(window, { lateFontShifts: { shifts, observer } });
        });
        const held: string[] = [];
        let released = 0;
        await page.route(/\.woff2$/, async (route) => {
          held.push(route.request().url());
          await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
          released += 1;
          await route.continue();
        });

        // Not until the load event: the browser holds that back for the font files.
        await page.goto(path, { waitUntil: "domcontentloaded" });
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
        // The body text's font while the font files are still held back.
        const before = await fontsUsed(page, "main p");
        const releasedBefore = released;
        const { firstPaint, shifts } = await page.evaluate(async () => {
          await document.fonts.ready;
          // Two frames for the fonts' layout, then the shifts the observer hasn't delivered yet.
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          const { shifts, observer } = (
            window as unknown as {
              lateFontShifts: { shifts: Shift[]; observer: PerformanceObserver };
            }
          ).lateFontShifts;
          const all = [...shifts, ...(observer.takeRecords() as unknown as Shift[])];
          return {
            firstPaint: performance.getEntriesByName("first-contentful-paint")[0]?.startTime,
            shifts: all.map(({ value, hadRecentInput }) => ({ value, hadRecentInput })),
          };
        });
        const after = await fontsUsed(page, "main p");

        // The test means something only if the fonts really came after the page was on screen.
        expect(held.length).toBeGreaterThan(0);
        expect(firstPaint).toBeLessThan(HOLD_MS);
        expect(releasedBefore, "font files let through before the first look").toBe(0);
        expect(before, "the body text's font before the fonts arrived").not.toContain("Figtree");
        // Whatever the machine's fallback font, the text keeps it: Figtree doesn't swap in.
        expect(after, "the body text's font after the fonts arrived").toEqual(before);
        const moved = shifts
          .filter((shift) => !shift.hadRecentInput)
          .reduce((sum, shift) => sum + shift.value, 0);
        expect(moved, JSON.stringify(shifts)).toBeLessThan(0.1);
      });
    }
  });
}

// On a normal load the text is in Figtree. Each page preloads the font files (next.config.ts,
// reactMaxHeadersLength), and the browser waits briefly for a preloaded "optional" font before the
// first paint. Without the preload, Figtree is found only after the CSS, too late, and the page keeps
// its fallback font even on a fast connection. Every load here is a first visit: page.route, which
// blockSanity uses, turns the browser's cache off.

/**
 * How many font files the server's response preloads, in its HTML head or in a Link header, for the
 * failure message (Figtree and Besley: 2). Not the page's DOM: the client adds preload tags
 * there later, too late to count.
 */
async function fontPreloads(response: Response | null): Promise<number> {
  if (!response) return 0;
  const head = (await response.text()).split("</head>")[0];
  const link = (await response.headerValue("link")) ?? "";
  return (
    (head.match(/<link[^>]*rel="preload"[^>]*as="font"/g) ?? []).length +
    (link.match(/as="font"/g) ?? []).length
  );
}

test.describe("on a normal load", () => {
  for (const path of ["/", "/events", "/blog", "/sign-in"]) {
    test(`${path} shows its text in Figtree${blogTag(path)}`, async ({ page }) => {
      await blockSanity(page);
      const response = await page.goto(path);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const preloads = await fontPreloads(response);
      expect(
        await fontsUsed(page, "main p"),
        `font files the response preloads: ${preloads}`,
      ).toContain("Figtree");
    });
  }

  test("/account shows its text in Figtree", async ({ page }) => {
    await blockSanity(page);
    await page.goto("/sign-in?next=%2Faccount");
    const form = page.getByRole("region", { name: "Sign in with a password" });
    await form.getByLabel("Email address").fill("casey.brooks@example.com");
    await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
    await form.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    // A full load, as a member opening My Account from a bookmark would.
    const response = await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const preloads = await fontPreloads(response);
    expect(
      await fontsUsed(page, "main p"),
      `font files the response preloads: ${preloads}`,
    ).toContain("Figtree");
  });
});
