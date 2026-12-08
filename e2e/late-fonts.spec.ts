import { expect, test } from "@playwright/test";
import { blockSanity } from "./support/sanity";

// On a slow first visit the web fonts can arrive after the page is on screen (bug op-3ad.15).
// Swapping Inter in then re-wrapped text and moved what was below it. Inter is "optional" now
// (app/layout.tsx), so the page keeps the font it first showed. These tests hold the font files
// back until the page is on screen, then add up what moved, as Core Web Vitals counts it (layout
// shifts without recent input; 0.1 or less is good). How far a swap moves a page depends on the
// machine's fallback font (docs/performance.md): on the factory server, which has no Arial, the
// old code failed here with 0.276 for /events on the 390px phone and 0.116 for / at 412px.

/** How long the font files are held back: well after the page's first paint. */
const HOLD_MS = 2_000;

type Shift = { value: number; hadRecentInput: boolean };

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
      test(`${path} doesn't move when the fonts arrive late`, async ({ page }, testInfo) => {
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
        await page.route(/\.woff2$/, async (route) => {
          held.push(route.request().url());
          await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
          await route.continue();
        });

        await page.goto(path);
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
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

        // The test means something only if the fonts really came after the page was on screen.
        expect(held.length).toBeGreaterThan(0);
        expect(firstPaint).toBeLessThan(HOLD_MS);
        const moved = shifts
          .filter((shift) => !shift.hadRecentInput)
          .reduce((sum, shift) => sum + shift.value, 0);
        expect(moved, JSON.stringify(shifts)).toBeLessThan(0.1);
      });
    }
  });
}
