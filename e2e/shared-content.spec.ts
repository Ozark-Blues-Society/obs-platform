import { randomInt, randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import { FIXTURE_PASSWORD } from "./support/member-files";
import {
  announcePublishTo,
  countQueries,
  deleteFromStandIn,
  holdAnswers,
  openSharedPreviewLink,
  writeToStandIn,
} from "./support/sanity";

// Everyone at the same level shares one read of a page, post or event for a minute (fetchForLevel()
// in sanity/content/index.ts). These tests check what that saves, who gets what from it, how an
// editor's change gets past it, and what happens when Sanity doesn't answer. Each makes its own
// pages, so what the site has kept of them comes from this test alone.

const TEXT = "E2E text only for those who may read the page.";

// Synthetic fixture members (scripts/fixtures/members.mts), and a visitor.
const VIEWERS = {
  visitor: null,
  // an Individual member whose membership ended 14 days ago;
  lapsed: "lena.park@example.com",
  // active members.
  individual: "shannon.oneal@example.com",
  artist: "tasha.moore@example.com",
};
type ViewerName = keyof typeof VIEWERS;

function pageFor(visibility: { audience: string; levels?: string[] }) {
  const slug = `e2e-shared-${randomUUID()}`;
  const children = [{ _type: "span", _key: "s", text: TEXT, marks: [] }];
  return {
    _id: `page-${slug}`,
    _type: "page",
    title: `E2E shared page ${slug}`,
    slug: { _type: "slug", current: slug },
    template: "standard",
    visibility: { _type: "visibility", ...visibility },
    menuPlacement: "none",
    blocks: [
      {
        _type: "textBlock",
        _key: "text",
        body: [{ _type: "block", _key: "b", style: "normal", markDefs: [], children }],
      },
    ],
  };
}

/** Runs the test with the page in Sanity, given its slug. */
async function withPage(
  request: APIRequestContext,
  page: ReturnType<typeof pageFor>,
  run: (slug: string) => Promise<void>,
) {
  await writeToStandIn(request, [{ create: page }]);
  try {
    await run(page.slug.current);
  } finally {
    await deleteFromStandIn(request, [page._id, `drafts.${page._id}`]);
  }
}

/** All the server sends for a page: its HTML, and what following a link to it fetches. */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect([html.status(), rsc.status()]).toEqual([200, 200]);
  return `${await html.text()}\n${await rsc.text()}`;
}

/**
 * What a visit gets without a query to Sanity with `about` in its parameters. It takes the first
 * such visit: a publish in another test, or the end of the minute, can come between two.
 */
async function visitFromCache(request: APIRequestContext, path: string, about: string) {
  let sent = "";
  await expect(async () => {
    const before = await countQueries(request, about);
    sent = await everythingSent(request, path);
    expect(await countQueries(request, about), `queries about ${about}`).toBe(before);
  }).toPass({ timeout: 10_000 });
  return sent;
}

async function contextFor(browser: Browser, viewer: ViewerName): Promise<BrowserContext> {
  const context = await browser.newContext();
  const email = VIEWERS[viewer];
  if (email) {
    const page = await context.newPage();
    await page.goto("/sign-in?next=%2Faccount");
    const form = page.getByRole("region", { name: "Sign in with a password" });
    await form.getByLabel("Email address").fill(email);
    await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
    await form.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.close();
  }
  return context;
}

test("once a page or a month of events has been read, visits ask Sanity nothing", async ({
  request,
}) => {
  await withPage(request, pageFor({ audience: "everyone" }), async (slug) => {
    expect(await visitFromCache(request, `/${slug}`, slug)).toContain(TEXT);
  });
  // More than ten years ahead, where no other test looks.
  const month = `${new Date().getFullYear() + 10 + randomInt(20)}-05`;
  await visitFromCache(request, `/events?month=${month}&view=list`, `"fromDate":"${month}-01"`);
});

test("each level gets its own answer from the cache, whoever came first", async ({
  browser,
  request,
}) => {
  const names = Object.keys(VIEWERS) as ViewerName[];
  const contexts = await Promise.all(names.map((name) => contextFor(browser, name)));
  const viewers = names.map((name, index) => ({ name, as: contexts[index].request }));
  const pages = [
    { visibility: { audience: "members" }, readers: ["individual", "artist"] },
    { visibility: { audience: "levels", levels: ["artist"] }, readers: ["artist"] },
  ];
  try {
    for (const { visibility, readers } of pages) {
      for (const order of [viewers, viewers.toReversed()]) {
        await withPage(request, pageFor(visibility), async (slug) => {
          for (const { name, as } of order) {
            const sent = await visitFromCache(as, `/${slug}`, slug);
            expect(sent, name).toContain(`E2E shared page ${slug}`);
            expect(sent.includes(TEXT), `${name} gets the text`).toBe(readers.includes(name));
          }
        });
      }
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("a preview always reads Sanity, and what it read stays out of the cache", async ({
  page,
  request,
}) => {
  const published = pageFor({ audience: "everyone" });
  await withPage(request, published, async (slug) => {
    const title = `E2E draft of ${slug}`;
    await writeToStandIn(request, [
      { create: { ...published, _id: `drafts.${published._id}`, title } },
    ]);
    expect(await visitFromCache(request, `/${slug}`, slug)).not.toContain(title);
    await openSharedPreviewLink(page, `/${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    expect(await visitFromCache(request, `/${slug}`, slug)).not.toContain(title);
  });
});

for (const open of ["an open page", "an open preview"]) {
  test(`with ${open}, an editor's change is on the site at once`, async ({ page, request }) => {
    const before = pageFor({ audience: "everyone" });
    await withPage(request, before, async (slug) => {
      const publish = await announcePublishTo(page);
      if (open === "an open preview") await openSharedPreviewLink(page, `/${slug}`);
      else await page.goto(`/${slug}`);
      await expect(page.getByText(TEXT)).toBeVisible();
      expect(await visitFromCache(request, `/${slug}`, slug)).toContain(TEXT);

      // The page is for members from now on. Its title is public.
      const title = `E2E members' page ${slug}`;
      const visibility = { _type: "visibility", audience: "members" };
      await writeToStandIn(request, [{ createOrReplace: { ...before, title, visibility } }]);
      publish();

      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.getByText(TEXT)).toHaveCount(0);
      const next = await everythingSent(request, `/${slug}`);
      expect(next).toContain(title);
      expect(next).not.toContain(TEXT);
    });
  });
}

test("when an answer never comes, nobody waits longer than the limit, and the next visit asks again", async ({
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");
  await withPage(request, pageFor({ audience: "everyone" }), async (slug) => {
    const answer = await holdAnswers(request, slug);
    const start = Date.now();
    const visit = async () => (await request.get(`/${slug}`)).text();
    for (const sent of await Promise.all([visit(), visit()])) expect(sent).not.toContain(TEXT);
    // SANITY_TIMEOUT_MS in sanity/live.ts, and time to spare for a busy machine.
    expect(Date.now() - start).toBeLessThan(10_000 + 5_000);
    expect(await countQueries(request, slug), "both visits shared one read").toBe(1);

    await answer();
    expect(await visit()).toContain(TEXT);
  });
});
