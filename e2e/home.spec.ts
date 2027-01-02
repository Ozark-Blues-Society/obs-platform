import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { ABOUT_PAGE, MEMBERS_ONLY_MARKER, POSTS, SPONSORS } from "./fixtures/sanity-content.mts";
import { EVENTS, VENUES } from "./fixtures/sanity-events.mts";
import { HOME_PAGE } from "./fixtures/sanity-site-settings.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { blockSanity } from "./support/sanity";

// The home page (backlog P-1), filled from the e2e stand-in for Sanity: Site settings' words and
// photo (fixtures/sanity-site-settings.mts), the events (fixtures/sanity-events.mts), and the About
// page, posts and sponsors (fixtures/sanity-content.mts). The About section has that page's first
// text and photo (decision 0041). Next up is the soonest event that doesn't repeat: the
// concert, in 6 days. Upcoming events lists the others coming within a year, each once: the weekly
// jam (next in 5 days) and the members' social (in 9), whose venue holds MEMBERS_ONLY_MARKER. The
// latest posts show only while the blog does (e2e/support/blog.ts): the recap, then the two
// members-only posts, which hold the marker too.

const onPhone = (testInfo: TestInfo) => testInfo.project.name === "phone";

// The page's photos, the posts' covers and the sponsors' logos are on Sanity's image CDN: keep those
// requests on the machine.
test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

/** The latest posts' section, and the one about the Society. */
const LATEST_POSTS = "News, recaps & band spotlights";
const ABOUT = "About the Society";

/**
 * An active Artist or Sponsor member (scripts/fixtures/members.mts) that no test signs out: they
 * may see the social and both members-only posts.
 */
const memberWhoSeesAll = (testInfo: TestInfo) =>
  onPhone(testInfo) ? "russell.boyd@example.com" : "tasha.moore@example.com";

/** Everything the server sends for the page: its HTML, and the RSC payload of a client-side visit. */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

test("home page renders its heading and title", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Ozark Blues Society/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
});

test("home page fits the viewport without horizontal scrolling", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Membership starts at $30 a year." }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a visitor sees the Studio's words, the next events, About, the newsletter signup box, the sponsors and the membership band", async ({
  page,
}) => {
  await page.goto("/");
  const main = page.getByRole("main");

  await expect(main.getByRole("heading", { level: 1 })).toHaveText(HOME_PAGE.headline);
  await expect(main.getByText(HOME_PAGE.eyebrow)).toBeVisible();
  await expect(main.getByText(HOME_PAGE.intro)).toBeVisible();
  await expect(main.getByRole("link", { name: "Become a Member" })).toHaveAttribute(
    "href",
    "/join",
  );
  await expect(main.getByRole("link", { name: "See Upcoming Shows" })).toHaveAttribute(
    "href",
    "/events",
  );
  await expect(main.getByRole("link", { name: "Donate" })).toHaveAttribute("href", "/donate");

  const nextUp = main.getByRole("region", { name: "Next up" });
  await expect(nextUp.getByRole("heading", { level: 3 })).toHaveText(EVENTS.concert.title);
  await expect(nextUp.getByText(`${VENUES.open.name} · `, { exact: false })).toBeVisible();
  const details = nextUp.getByRole("link");
  await expect(details).toHaveAttribute("href", `/events/${EVENTS.concert.slug}`);
  // "Details", with the event's name for screen readers. Chromium puts a space before the colon:
  // the name's last part is in its own box inside the button's flex box.
  await expect(details).toHaveAccessibleName(new RegExp(`^Details ?: ${EVENTS.concert.title}$`));

  const upcoming = main.getByRole("region", { name: "Upcoming events" });
  await expect(upcoming.getByRole("heading", { level: 3 })).toHaveText([
    EVENTS.jam.title,
    EVENTS.social.title,
  ]);
  const social = upcoming.getByRole("article").filter({ hasText: EVENTS.social.title });
  await expect(social.getByText("Members only")).toBeVisible();
  await expect(social.getByText("Location visible to members")).toBeVisible();
  await expect(upcoming.getByRole("link", { name: /Full calendar/ })).toHaveAttribute(
    "href",
    "/events",
  );

  // The blog is hidden, and About has its place, between the events and the sponsors (decision 0041):
  // the About page's first text and photo, not the rest of it.
  const about = main.getByRole("region", { name: ABOUT });
  await expect(about.getByRole("heading", { level: 3 })).toHaveText([ABOUT_PAGE.textHeading]);
  await expect(about.getByText(ABOUT_PAGE.text)).toBeVisible();
  await expect(about.getByRole("img", { name: ABOUT_PAGE.photo.alt })).toBeVisible();
  await expect(about.getByText(ABOUT_PAGE.photo.caption)).toBeVisible();
  await expect(main.getByText(ABOUT_PAGE.boardHeading)).toHaveCount(0);
  await expect(main.getByText("From the blog")).toHaveCount(0);

  // It works in e2e/newsletter-signup.spec.ts.
  const newsletter = main.getByRole("region", { name: "Get our newsletter" });
  await expect(newsletter.getByLabel("Email address")).toBeVisible();

  const sponsors = main.getByRole("region", { name: "Our sponsors" });
  await expect(sponsors.getByText(SPONSORS.current.blurb)).toBeVisible();

  const band = main.getByRole("region", { name: "Membership starts at $30 a year." });
  await expect(band.getByText(HOME_PAGE.membershipText)).toBeVisible();
  await expect(band.getByRole("link", { name: "See membership benefits" })).toHaveAttribute(
    "href",
    "/join",
  );

  const tops = await Promise.all(
    [upcoming, about, newsletter, sponsors, band].map(
      async (section) => (await section.boundingBox())!.y,
    ),
  );
  expect(tops).toEqual([...tops].sort((a, b) => a - b));

  // The Studio's photo, faintly behind the headline: decoration, so screen readers skip it.
  const photo = main.locator("[aria-hidden='true'] img");
  await expect(photo).toHaveCount(1);
  await expect(photo).toHaveAttribute("alt", "");
  await expect(photo).toHaveAttribute("src", /e2eHomePhoto1-1600x900\.jpg/);
});

test("a visitor gets nothing members-only from the home page", async ({ request }) => {
  const sent = await everythingSent(request, "/");

  // The members-only items are there, with only what everyone may see.
  expect(sent).toContain(EVENTS.social.title);
  expect(sent).not.toContain(MEMBERS_ONLY_MARKER);
});

test("a visitor sees the latest posts, and nothing members-only of them @blog-shown", async ({
  page,
  request,
}) => {
  await page.goto("/");
  const posts = page.getByRole("main").getByRole("region", { name: LATEST_POSTS });
  await expect(posts.getByRole("heading", { level: 3 })).toHaveText([
    POSTS.recap.title,
    POSTS.someLevels.title,
    POSTS.members.title,
  ]);
  await expect(posts.getByText(`The summary of ${POSTS.recap.title}.`)).toBeVisible();
  await expect(posts.getByText("Members only")).toHaveCount(2);
  await expect(posts.getByRole("link", { name: /All posts/ })).toHaveAttribute("href", "/blog");

  const sent = await everythingSent(request, "/");
  expect(sent).toContain(POSTS.members.title);
  expect(sent).toContain(POSTS.someLevels.title);
  expect(sent).not.toContain(MEMBERS_ONLY_MARKER);
  expect(sent).not.toContain(`The summary of ${POSTS.members.title}`);
  expect(sent).not.toContain(`The summary of ${POSTS.someLevels.title}`);
});

test("a signed-in member sees the members-only posts' summaries @blog-shown", async ({
  page,
}, testInfo) => {
  await signIn(page, memberWhoSeesAll(testInfo));
  await page.goto("/");
  const posts = page.getByRole("main").getByRole("region", { name: LATEST_POSTS });
  await expect(posts.getByText(`The summary of ${POSTS.members.title}.`)).toBeVisible();
  await expect(posts.getByText(`The summary of ${POSTS.someLevels.title}.`)).toBeVisible();
});

test("a signed-in member sees the members-only event's venue", async ({ page }, testInfo) => {
  await signIn(page, memberWhoSeesAll(testInfo));
  await page.goto("/");
  const main = page.getByRole("main");

  const social = main
    .getByRole("region", { name: "Upcoming events" })
    .getByRole("article")
    .filter({ hasText: EVENTS.social.title });
  await expect(social.getByText(VENUES.secret.name)).toBeVisible();
  await expect(social.getByText("Location visible to members")).toHaveCount(0);
  // So the visitor's check above would see the marker if it were sent.
  expect(await everythingSent(page.request, "/")).toContain(MEMBERS_ONLY_MARKER);
});

test("Next up sits under the headline on a phone and beside it on a computer", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const headline = await main.getByRole("heading", { level: 1 }).boundingBox();
  const nextUp = await main.getByRole("region", { name: "Next up" }).boundingBox();
  expect(headline && nextUp).toBeTruthy();

  if (onPhone(testInfo)) {
    expect(nextUp!.y).toBeGreaterThanOrEqual(headline!.y + headline!.height);
  } else {
    expect(nextUp!.x).toBeGreaterThanOrEqual(headline!.x + headline!.width);
  }
});

test("About has its photo under the text on a phone and beside it on a computer, and opens the page", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const about = page.getByRole("main").getByRole("region", { name: ABOUT });
  const text = await about.getByText(ABOUT_PAGE.text).boundingBox();
  const photo = await about.getByRole("figure").boundingBox();
  expect(text && photo).toBeTruthy();

  if (onPhone(testInfo)) {
    expect(photo!.y).toBeGreaterThanOrEqual(text!.y + text!.height);
  } else {
    expect(photo!.x).toBeGreaterThanOrEqual(text!.x + text!.width);
  }

  await about.getByRole("link", { name: "More about us" }).click();
  await expect(page).toHaveURL(new RegExp(`/${ABOUT_PAGE.slug}$`));
  await expect(page.getByRole("heading", { level: 1, name: ABOUT_PAGE.title })).toBeVisible();
});

/** A white picture: the hardest photo an editor could choose, as the words over it are light. */
const WHITE_PHOTO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="white"/></svg>';

test("the hero's words keep AA contrast over any photo", async ({ page }, testInfo) => {
  // Axe can't measure text over a photo, so this does, over an all-white one: the page's blue lies
  // over the photo where the words are (`photo-hero` in app/globals.css). It photographs what is
  // behind each line with the words hidden, at widths where the words and the photo meet differently.
  // The buttons aren't among them: they have a solid color behind their words.
  await page.route("https://cdn.sanity.io/**", (route) =>
    route.fulfill({ body: WHITE_PHOTO, contentType: "image/svg+xml" }),
  );
  const height = page.viewportSize()!.height;
  for (const width of onPhone(testInfo) ? [320, 390, 480] : [768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main.getByRole("region", { name: "Next up" })).toBeVisible();
    const photo = main.locator(".photo-hero img");
    await expect
      .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);

    const lines = await main.getByRole("heading", { level: 1 }).evaluate(linesOverThePhoto);
    expect(lines.map((line) => line.text)).toEqual([
      HOME_PAGE.eyebrow,
      HOME_PAGE.headline,
      HOME_PAGE.intro,
    ]);

    // Hide the words, and the skip link, which a capture beyond the screen can draw over the page.
    await page.addStyleTag({
      content: "[data-over-photo], .fixed { visibility: hidden !important; }",
    });
    const clip = {
      x: Math.floor(Math.min(...lines.flatMap((line) => line.boxes.map((box) => box.x)))),
      y: Math.floor(Math.min(...lines.flatMap((line) => line.boxes.map((box) => box.y)))),
    };
    const right = Math.ceil(Math.max(...lines.flatMap((l) => l.boxes.map((b) => b.x + b.width))));
    const bottom = Math.ceil(Math.max(...lines.flatMap((l) => l.boxes.map((b) => b.y + b.height))));
    const behind = await page.screenshot({
      fullPage: true,
      scale: "css",
      clip: { ...clip, width: right - clip.x, height: bottom - clip.y },
    });

    const ratios = await page.evaluate(lowestContrast, {
      png: behind.toString("base64"),
      origin: clip,
      lines,
    });
    for (const [i, line] of lines.entries()) {
      expect(ratios[i], `"${line.text}" over the photo at ${width}px`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

type LineOverPhoto = {
  text: string;
  /** The text's color, as red, green and blue from 0 to 255. */
  color: [number, number, number];
  /** Each line of the text, in page coordinates. */
  boxes: { x: number; y: number; width: number; height: number }[];
};

/**
 * The words in the hero that are right over its photo, not on a panel or a solid button, marked with
 * data-over-photo so they can be hidden. Runs in the page, from the hero's heading.
 */
function linesOverThePhoto(heading: Element): LineOverPhoto[] {
  // A box's own background hides what's behind it when it's opaque: "rgb(…)" or "rgba(…, 1)".
  const opaque = (box: Element) => /^rgb\(|, 1\)$/.test(getComputedStyle(box).backgroundColor);
  // The hero's own blue is behind the photo.
  const hero = heading.closest(".isolate")!;
  const lines: LineOverPhoto[] = [];
  const texts = document.createTreeWalker(hero, NodeFilter.SHOW_TEXT);
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const words = text.textContent?.trim();
    const parent = text.parentElement;
    if (!words || !parent?.checkVisibility({ visibilityProperty: true })) continue;
    let backdrop: Element | null = parent;
    while (backdrop && backdrop !== hero && !opaque(backdrop)) backdrop = backdrop.parentElement;
    if (backdrop !== hero) continue;
    const rgb = getComputedStyle(parent).color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    if (!rgb) throw new Error(`"${words}" has a color this check can't read`);
    const range = document.createRange();
    range.selectNodeContents(text);
    parent.dataset.overPhoto = "";
    lines.push({
      text: words,
      color: [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])],
      boxes: [...range.getClientRects()]
        .filter((box) => box.width > 0)
        .map((box) => ({
          x: box.x + window.scrollX,
          y: box.y + window.scrollY,
          width: box.width,
          height: box.height,
        })),
    });
  }
  return lines;
}

/**
 * For each line, the WCAG contrast between its color and the background pixel under it that comes
 * closest to that color. Runs in the page, which decodes the photo (a PNG at 1 pixel per CSS px).
 */
async function lowestContrast({
  png,
  origin,
  lines,
}: {
  png: string;
  origin: { x: number; y: number };
  lines: LineOverPhoto[];
}): Promise<number[]> {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [image.width, image.height];
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, image.width, image.height).data;
  const luminance = ([r, g, b]: number[]) => {
    const [lr, lg, lb] = [r, g, b].map((value) => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  };
  return lines.map(({ color, boxes }) => {
    const text = luminance(color);
    let lowest = Infinity;
    for (const box of boxes) {
      const [left, top] = [Math.floor(box.x - origin.x), Math.floor(box.y - origin.y)];
      const right = Math.min(image.width, Math.ceil(box.x + box.width - origin.x));
      const bottom = Math.min(image.height, Math.ceil(box.y + box.height - origin.y));
      for (let y = Math.max(0, top); y < bottom; y++) {
        for (let x = Math.max(0, left); x < right; x++) {
          const i = (y * image.width + x) * 4;
          const behind = luminance([pixels[i], pixels[i + 1], pixels[i + 2]]);
          const [light, dark] = text > behind ? [text, behind] : [behind, text];
          lowest = Math.min(lowest, (light + 0.05) / (dark + 0.05));
        }
      }
    }
    return lowest;
  });
}
