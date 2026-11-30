import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { savePng } from "./save";

// Screenshots of the Content Studio for the volunteer guide (docs/volunteer-guide/):
// `GUIDE_STUDIO_TOKEN=<an Editor token> pnpm guide:screenshots`. The Studio can't run on the e2e
// stand-in, so these come from a real Sanity project with made-up content, the one in .env.local
// (the factory's development project, decision 0012, with the fixtures from `pnpm fixtures:sanity`).
// The token signs the Studio in as the token's own robot user, so no person's account shows. The
// page these screenshots need is made as a draft, never published, and deleted at the end.
const TOKEN = process.env.GUIDE_STUDIO_TOKEN ?? "";
const PROJECT_ID = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID ?? "";
const DATASET = process.env.NEXT_PUBLIC_SANITY_DATASET ?? "";

test.skip(
  !TOKEN || !PROJECT_ID || !DATASET,
  "Needs GUIDE_STUDIO_TOKEN, and the Sanity project and dataset in .env.local",
);
test.use({ viewport: { width: 1280, height: 900 } });

const EVENT = { id: "fixture-event-winter-revue", path: "/events/winter-blues-revue" };
const PAGE_ID = "drafts.guide-screenshots-page";

// While a screenshot is taken: no Next.js dev tools button and no Sanity news card.
const HIDDEN =
  'nextjs-portal, [data-ui="Popover"]:has([data-ui="whats-new-root"]) { display: none !important; }';

/** Saves a screenshot of the Studio, or of a part of it, with the focus on nothing. */
async function shoot(page: Page, name: string, part?: Locator) {
  await expect(page.getByText("Resolving locations")).toHaveCount(0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const png = await (part ?? page).screenshot({
    animations: "disabled",
    caret: "hide",
    style: HIDDEN,
  });
  await savePng(png, name);
}

/** Writes `mutations` to the project's dataset with the token, as the Studio would. */
async function mutate(request: APIRequestContext, mutations: unknown[]) {
  const response = await request.post(
    `https://${PROJECT_ID}.api.sanity.io/v2026-11-26/data/mutate/${DATASET}`,
    { headers: { authorization: `Bearer ${TOKEN}` }, data: { mutations } },
  );
  expect(response.status(), "writing to Sanity").toBe(200);
}

// The Studio keeps its sign-in in the browser's storage, under the project's ID; nothing else
// outside this computer is reached but Sanity.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(
    ([key, token]) => window.localStorage.setItem(key, JSON.stringify({ token })),
    [`__studio_auth_token_${PROJECT_ID}`, TOKEN],
  );
  await context.route(
    (url) =>
      !["localhost", "127.0.0.1"].includes(url.hostname) &&
      !/(^|\.)(sanity\.io|sanity-cdn\.com)$/.test(url.hostname),
    (route) => route.abort(),
  );
});

test.afterAll(async ({ request }) => {
  await mutate(request, [{ delete: { id: PAGE_ID } }]);
});

/** Opens a Studio address and waits for `ready` to show. */
async function openStudio(page: Page, url: string, ready: Locator) {
  await page.goto(url);
  await expect(ready).toBeVisible({ timeout: 90_000 });
  const gotIt = page.getByRole("button", { name: "Got it" });
  if (await gotIt.isVisible()) await gotIt.click();
}

/** The event page in Presentation's preview, once it's there. */
const previewHeading = (page: Page, name: string) =>
  page.frameLocator("iframe").getByRole("heading", { level: 1, name });

test("an event, the preview and sharing it", async ({ page }) => {
  test.setTimeout(150_000);
  await openStudio(
    page,
    `/studio/structure/event;${EVENT.id}`,
    page.getByRole("textbox", { name: "Title" }),
  );
  await expect(page.getByText("Annual Meeting and Board Election")).toBeVisible();
  await shoot(page, "studio-event");

  await openStudio(
    page,
    `/studio/presentation?preview=${EVENT.path}`,
    previewHeading(page, "Winter Blues Revue"),
  );
  // Presentation loads the preview again once it has turned on draft mode.
  await expect(page.getByRole("checkbox", { name: "Edit" })).toBeChecked();
  await expect(page.getByText("Loading.", { exact: true })).toHaveCount(0);
  await expect(previewHeading(page, "Winter Blues Revue")).toBeVisible();
  await shoot(page, "studio-presentation");

  await page.getByRole("button", { name: "Share this preview" }).click();
  await shoot(page, "studio-share-preview", page.getByRole("menu"));
});

test("a page's settings and blocks", async ({ page, request }) => {
  test.setTimeout(150_000);
  const text = (key: string, words: string) => ({
    _type: "block",
    _key: key,
    style: "normal",
    markDefs: [],
    children: [{ _type: "span", _key: `${key}s`, text: words, marks: [] }],
  });
  await mutate(request, [
    {
      createOrReplace: {
        _id: PAGE_ID,
        _type: "page",
        title: "Booking tips for bands",
        intro: "How to land gigs at local venues, from the Society's working musicians.",
        slug: { _type: "slug", current: "booking-tips-for-bands" },
        template: "standard",
        visibility: {
          _type: "visibility",
          audience: "levels",
          levels: ["band", "business", "sponsor"],
        },
        menuPlacement: "member-resources",
        menuOrder: 1,
        blocks: [
          {
            _type: "textBlock",
            _key: "intro",
            body: [text("p1", "Start with venues that already book blues, and call on a weekday.")],
          },
          {
            _type: "quoteBlock",
            _key: "quote",
            quote: "Bring a short video of a live set. Venues book what they can see.",
            attribution: "Lou Tate, harmonica",
          },
          {
            _type: "tableBlock",
            _key: "venues",
            heading: "Venues that book blues",
            source: "directory",
          },
          { _type: "upcomingEventsBlock", _key: "events", heading: "Coming up", count: 3 },
        ],
      },
    },
  ]);

  await openStudio(
    page,
    "/studio/structure/page;guide-screenshots-page",
    page.getByRole("textbox", { name: "Page title" }),
  );
  await shoot(page, "studio-who-can-see", page.getByTestId("field-visibility"));
  const blocks = page.getByTestId("field-blocks");
  await blocks.scrollIntoViewIfNeeded();
  await shoot(page, "studio-page-blocks", blocks);
});

test("site settings", async ({ page }) => {
  test.setTimeout(150_000);
  await openStudio(
    page,
    "/studio/structure/siteSettings",
    page.getByRole("tab", { name: "Membership" }),
  );
  await page.getByRole("tab", { name: "Membership" }).click();
  await shoot(page, "studio-site-settings");
});
