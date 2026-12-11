import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Decision 0024 §3: the options for the home page's section 2, the upcoming events under the hero,
// for Parker to pick from on the home preview. The home page itself keeps the approved design
// until he does. Checked at phone and desktop widths (the two projects), with axe as
// accessibility.spec.ts checks the site's pages, and on a phone at twice the text size, in Inter
// and in the fallback font.

const PAGES = [
  ["As approved", "/design-preview/home"],
  ["A: Tickets", "/design-preview/home/option-a"],
  ["B: Show bill", "/design-preview/home/option-b"],
  ["C: Spotlight", "/design-preview/home/option-c"],
] as const;

const HEADLINE = "Live music, local players, and the people who keep the blues alive.";
const WCAG_A_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
/** The web fonts' files (next/font serves Inter and DM Serif Display from this site). */
const FONT_FILES = /\/_next\/static\/media\/[^/]+\.woff2$/;

for (const [label, path] of PAGES) {
  test(`section 2 ${label}: the events, fitting the screen, with no axe violations`, async ({
    page,
  }) => {
    expect((await page.goto(path))?.status()).toBe(200);
    const section = page.getByRole("main").getByRole("region", { name: "Upcoming events" });

    await expect(section.getByRole("article")).toHaveCount(3);
    await expect(
      section.getByRole("link", { name: "Delta Night: Mavis Crane Band" }),
    ).toHaveAttribute("href", "/events/delta-night-mavis-crane-band");
    await expect(section.getByRole("link", { name: /^Full calendar/ })).toHaveAttribute(
      "href",
      "/events",
    );
    expect(await page.evaluate(sidewaysScroll)).toBeLessThanOrEqual(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    const { violations } = await new AxeBuilder({ page })
      .withTags([...WCAG_A_AA, "best-practice"])
      .exclude("nextjs-portal")
      .analyze();
    const failures = violations
      .filter(
        (v) =>
          v.tags.some((tag) => WCAG_A_AA.includes(tag)) ||
          v.impact === "serious" ||
          v.impact === "critical",
      )
      .map((v) => `${v.id}: ${v.nodes.map((node) => node.target.join(" ")).join(", ")}`);
    expect(failures).toEqual([]);
  });
}

test("the preview bar switches between the options", async ({ page }) => {
  await page.goto("/design-preview/home");
  const options = page
    .getByRole("navigation", { name: "Design preview" })
    .getByRole("list", { name: "Section 2, under the hero:" });

  for (const [label, path] of [...PAGES.slice(1), PAGES[0]]) {
    await options.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(path);
    await expect(options.getByRole("link", { name: label })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
  }
});

test("on a phone at twice the text size, section 2 shows all its text", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "phone",
    "Twice the text size is checked at a phone's width.",
  );

  for (const font of ["Inter", "the fallback font"]) {
    // A page keeps its fallback font when Inter comes late (app/layout.tsx).
    if (font !== "Inter") await page.route(FONT_FILES, (route) => route.abort());
    for (const [label, path] of PAGES) {
      await test.step(`${label}, in ${font}`, async () => {
        await page.goto(path);
        await expect(page.getByRole("region", { name: "Upcoming events" })).toBeVisible();
        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
        expect(await page.evaluate(cutOffInSection2), `${label}, in ${font}`).toEqual([]);
      });
    }
  }
});

function sidewaysScroll() {
  return document.documentElement.scrollWidth - document.documentElement.clientWidth;
}

/**
 * Section 2's text that a phone can't show: past the screen's edge, or past the edge of a box that
 * cuts off what doesn't fit (a ticket, the stage). The same rule as accessibility.spec.ts's.
 */
function cutOffInSection2(): string[] {
  const width = document.documentElement.clientWidth;
  const cut: string[] = [];
  const overflow = document.documentElement.scrollWidth - width;
  if (overflow > 0) cut.push(`the page scrolls sideways by ${overflow}px`);
  const section = [...document.querySelectorAll("main h2")]
    .find((heading) => heading.textContent === "Upcoming events")
    ?.closest("section");
  if (!section) return ["no section 2"];
  const texts = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const words = text.textContent?.trim();
    if (!words || !text.parentElement?.checkVisibility({ visibilityProperty: true })) continue;
    let [left, right] = [0, width];
    for (
      let box: HTMLElement | null = text.parentElement;
      box && box !== document.body;
      box = box.parentElement
    ) {
      const overflowX = getComputedStyle(box).overflowX;
      if (overflowX === "hidden" || overflowX === "clip") {
        const edges = box.getBoundingClientRect();
        [left, right] = [Math.max(left, edges.left), Math.min(right, edges.right)];
      }
    }
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = [...range.getClientRects()].filter((line) => line.width > 0);
    if (lines.some((line) => line.left < left - 1 || line.right > right + 1)) {
      cut.push(`"${words.slice(0, 50)}" is cut off`);
    }
  }
  return cut;
}
