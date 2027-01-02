import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  DONATE_PAGE,
  DONATION_FORM_EMBED_URL,
  DONATION_FORM_URL,
  PAYPAL_DONATION_URL,
} from "./fixtures/sanity-site-settings.mts";

// The Donate page (backlog P-6) against the e2e stand-in for Sanity, whose Site settings hold the
// page's words, a made-up address for the Society's Zeffy donation form and a made-up PayPal link
// (e2e/fixtures/sanity-site-settings.mts). The page's placeholders, for Site settings without the
// words and the form, and the page without a PayPal link are in its unit tests
// (components/donate/donate-content.test.tsx).
//
// Nothing reaches Zeffy, PayPal or any other host: each test refuses every request that would leave
// this machine, and answers the donation form's embed with a stand-in page.

const FRAME_TITLE = "Donation form on Zeffy";
const STAND_IN_HEADING = "Zeffy donation form stand-in";

/**
 * Refuses every request that would leave this machine, and answers the donation form's embed with a
 * stand-in page. Returns the addresses those requests were on their way to.
 */
async function keepOffline(page: Page): Promise<string[]> {
  const leaving: string[] = [];
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    async (route) => {
      const url = route.request().url();
      leaving.push(url);
      if (url === DONATION_FORM_EMBED_URL) {
        await route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="en"><title>Zeffy stand-in</title><main><h1>${STAND_IN_HEADING}</h1></main></html>`,
        });
      } else {
        await route.abort();
      }
    },
  );
  return leaving;
}

/** Whether any line of an element's text runs past the element's own edges. */
async function textRunsOut(element: Locator): Promise<boolean> {
  return element.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].some(
      (line) => line.left < box.left - 1 || line.right > box.right + 1,
    );
  });
}

test("shows what gifts pay for, beside the Society's donation form on Zeffy, with a PayPal link under it", async ({
  page,
}) => {
  const leaving = await keepOffline(page);
  await page.goto("/donate");

  await expect(page).toHaveTitle("Donate · Ozark Blues Society");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Donate" })).toBeVisible();
  await expect(main.getByText(DONATE_PAGE.intro)).toBeVisible();

  const words = main.getByRole("region", { name: "Where it goes" });
  await expect(words.getByText(DONATE_PAGE.impactText)).toBeVisible();
  await expect(words.getByRole("listitem")).toHaveText(
    DONATE_PAGE.impactItems.map(({ amount, text }) => amount + text),
  );
  await expect(words.locator("li strong")).toHaveText(
    DONATE_PAGE.impactItems.map(({ amount }) => amount),
  );

  const donation = main.getByRole("region", { name: "Donation form" });
  const frame = donation.locator("iframe");
  await expect(frame).toHaveAttribute("title", FRAME_TITLE);
  await expect(frame).toHaveAttribute("src", DONATION_FORM_EMBED_URL);
  // The frame loads once it's near the screen: on a phone it comes after the words.
  await frame.scrollIntoViewIfNeeded();
  await expect(
    page.frameLocator(`iframe[title="${FRAME_TITLE}"]`).getByRole("heading", {
      name: STAND_IN_HEADING,
    }),
  ).toBeVisible();
  await expect(
    donation.getByRole("link", { name: "open the donation form on Zeffy" }),
  ).toHaveAttribute("href", DONATION_FORM_URL);
  await expect(donation.getByText("Prefer PayPal? Give with PayPal")).toBeVisible();
  await expect(donation.getByRole("link", { name: "Give with PayPal" })).toHaveAttribute(
    "href",
    PAYPAL_DONATION_URL,
  );
  await expect(main.getByText("Placeholder", { exact: true })).toHaveCount(0);

  // The form's page in its frame, and nothing else: the site runs no script of Zeffy's, and asks
  // PayPal for nothing until someone follows the link.
  expect(leaving).toEqual([DONATION_FORM_EMBED_URL]);
});

test("fits the screen: the form follows the words on a phone, and sits beside them on a computer, and a long web address breaks", async ({
  page,
}, testInfo) => {
  await keepOffline(page);
  await page.goto("/donate");

  const words = page.getByRole("region", { name: "Where it goes" });
  const donation = page.getByRole("region", { name: "Donation form" });
  await expect(donation.locator("iframe")).toBeAttached();
  const wordsBox = (await words.boundingBox())!;
  const donationBox = (await donation.boundingBox())!;
  if (testInfo.project.name === "phone") {
    expect(donationBox.y).toBeGreaterThanOrEqual(wordsBox.y + wordsBox.height);
    expect(donationBox.x).toBeCloseTo(wordsBox.x, 0);
  } else {
    expect(donationBox.x).toBeGreaterThanOrEqual(wordsBox.x + wordsBox.width);
    expect(donationBox.y).toBeCloseTo(wordsBox.y, 0);
  }
  // PayPal comes under the form, at both widths.
  const frameBox = (await donation.locator("iframe").boundingBox())!;
  const paypalBox = (await donation.getByRole("link", { name: "Give with PayPal" }).boundingBox())!;
  expect(paypalBox.y).toBeGreaterThanOrEqual(frameBox.y + frameBox.height);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);

  // The editors' long web address stays inside the intro and the words, on a phone too.
  expect(await textRunsOut(page.getByText(DONATE_PAGE.intro))).toBe(false);
  const report = words.getByRole("link", { name: DONATE_PAGE.reportLink.text });
  await expect(report).toHaveAttribute("href", DONATE_PAGE.reportLink.href);
  expect(await textRunsOut(report.locator("xpath=.."))).toBe(false);
});
