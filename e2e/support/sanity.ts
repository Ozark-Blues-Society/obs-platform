import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { SHARED_PREVIEW_SECRET } from "../fixtures/sanity-content.mts";

/** The stand-in for Sanity's API: SANITY_STAND_IN_PORT, or E2E_PORT + 400 as in playwright.config.ts. */
export const SANITY_STAND_IN_URL = `http://127.0.0.1:${
  process.env.SANITY_STAND_IN_PORT ?? Number(process.env.E2E_PORT ?? 3000) + 400
}`;

// The made-up tokens playwright.config.ts gives the stand-in and the app.
const READ_TOKEN = "e2e-stand-in-token";
export const WRITE_TOKEN = "e2e-stand-in-write-token";
const API = `${SANITY_STAND_IN_URL}/v2026-11-26/data`;

/**
 * Runs a GROQ query on the stand-in's documents, as the app's read token: "raw" sees drafts and
 * published documents alike, "published" only what visitors could get.
 */
export async function queryStandIn<T>(
  request: APIRequestContext,
  query: string,
  params: Record<string, unknown> = {},
  perspective: "raw" | "published" = "raw",
): Promise<T> {
  const response = await request.post(`${API}/query/development?perspective=${perspective}`, {
    headers: { authorization: `Bearer ${READ_TOKEN}` },
    data: { query, params },
  });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { result: T }).result;
}

/** Deletes documents a test wrote to the stand-in, such as a gig's drafts. */
export async function deleteFromStandIn(request: APIRequestContext, ids: readonly string[]) {
  if (ids.length === 0) return;
  const response = await request.post(`${API}/mutate/development`, {
    headers: { authorization: `Bearer ${WRITE_TOKEN}` },
    data: { mutations: ids.map((id) => ({ delete: { id } })) },
  });
  expect(response.status(), await response.text()).toBe(200);
}

/**
 * Keeps Sanity's servers out of a test: requests to them fail at once, as if offline. CI has no
 * Sanity project, so the Studio then shows its own "can't reach Sanity" screen.
 */
export async function blockSanity(page: Page) {
  await page.route(/^https:\/\/([a-z0-9-]+\.)*(sanity\.io|sanity-cdn\.com)\//, (route) =>
    route.abort(),
  );
}

/**
 * Opens a shared preview link to `path`, as someone it was sent to would: /api/draft-mode/enable
 * checks the link's secret with Sanity (here the e2e stand-in), turns on draft mode and redirects to
 * the page. The server sets the draft-mode cookie itself, because its value must be the running
 * server's preview ID: `next start` uses the build's, and `next dev` makes a new one each time it
 * starts.
 */
export async function openSharedPreviewLink(page: Page, path = "/") {
  const link = `/api/draft-mode/enable?${new URLSearchParams({
    "sanity-preview-secret": SHARED_PREVIEW_SECRET,
    "sanity-preview-pathname": path,
  })}`;
  const response = await page.goto(link);
  expect(response?.status(), `opening the shared preview link to ${path}`).toBe(200);
  await expect(page).toHaveURL(path);
}

/**
 * Writes documents to the stand-in as the Studio would, such as gigs an editor has looked at:
 * Sanity mutations (createOrReplace, delete, ...), in one transaction.
 */
export async function writeToStandIn(
  request: APIRequestContext,
  mutations: readonly Record<string, unknown>[],
) {
  const response = await request.post(`${API}/mutate/development`, {
    headers: { authorization: `Bearer ${WRITE_TOKEN}` },
    data: { mutations },
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** How many queries the site has sent with this text in their parameters, such as a page's slug. */
export async function countQueries(request: APIRequestContext, about: string): Promise<number> {
  const response = await request.get(`${SANITY_STAND_IN_URL}/stand-in/queries`, {
    params: { about },
  });
  return ((await response.json()) as { count: number }).count;
}

/** Leaves queries with this text in their parameters without an answer, until the returned function is called. */
export async function holdAnswers(request: APIRequestContext, about: string) {
  const held = `${SANITY_STAND_IN_URL}/stand-in/held?${new URLSearchParams({ about })}`;
  expect((await request.post(held)).status()).toBe(200);
  return async () => {
    expect((await request.delete(held)).status()).toBe(200);
  };
}

/**
 * Holds the page's Sanity Live connection open until the returned function is called, which tells
 * the page that an editor has published something. Later connections go to the stand-in. Call it
 * before opening the page.
 */
export async function announcePublishTo(page: Page): Promise<() => void> {
  let announce!: () => void;
  const announced = new Promise<void>((resolve) => {
    announce = resolve;
  });
  await page.route(
    /\/data\/live\/events\//,
    async (route) => {
      await announced;
      await route.fulfill({
        headers: {
          "content-type": "text/event-stream",
          "access-control-allow-origin": new URL(page.url()).origin,
          "access-control-allow-credentials": "true",
        },
        // The tag is the one the stand-in gives every answer.
        body: 'retry: 600000\n\nevent: welcome\ndata: {}\n\nid: 1\nevent: message\ndata: {"tags":["s1:e2e"]}\n\n',
      });
    },
    { times: 1 },
  );
  return announce;
}
