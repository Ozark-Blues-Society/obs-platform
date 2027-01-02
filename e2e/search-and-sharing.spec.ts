import { expect, test, type APIRequestContext } from "@playwright/test";
import { oldAddressRedirects } from "../lib/site/redirects";
import {
  DIRECTORY,
  DRAFT_MARKER,
  JUKE_JOINT,
  MEMBERS_ONLY_MARKER,
  PAGES,
  POSTS,
} from "./fixtures/sanity-content.mts";
import { DRAFT_VENUE, EVENTS, EVENT_PHOTOS, VENUES } from "./fixtures/sanity-events.mts";
import { blockSanity } from "./support/sanity";

// What search engines and link previews read (backlog P-7): robots.txt, sitemap.xml, the icons,
// the share tags and the old site's addresses. The tests' build isn't production, so robots.txt
// turns every search engine away; app/robots.test.ts covers production's rules, and
// app/sitemap.test.ts its sitemap, empty until ALLOW_SEARCH_ENGINES is on.

test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

test("robots.txt turns search engines away from a copy that isn't production", async ({
  request,
}) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  const text = await response.text();
  expect(text).toContain("User-Agent: *\nDisallow: /\n");
  expect(text).not.toContain("Sitemap:");
});

test("no page names a canonical address on a copy that keeps search engines out", async ({
  request,
}) => {
  // A canonical link tells search engines which address to list, so it would invite them too. No
  // page has one today: one that gets one must ask welcomesSearchEngines() first.
  for (const path of [
    "/",
    "/events",
    `/events/${EVENTS.concert.slug}`,
    `/${PAGES.standard.slug}`,
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).not.toMatch(/rel="canonical"/i);
    expect(response.headers().link ?? "", path).not.toMatch(/canonical/i);
  }
});

/** sitemap.xml, and the paths it lists. */
async function readSitemap(request: APIRequestContext) {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("xml");
  const xml = await response.text();
  // Its addresses start with SITE_URL as the site was built: this machine's, for the tests' build.
  const locations = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url!));
  expect(new Set(locations.map(({ origin }) => origin))).toEqual(
    new Set(["http://localhost:3000"]),
  );
  return { xml, paths: locations.map(({ pathname }) => pathname) };
}

test("sitemap.xml lists what everyone can see, and nothing members-only or unpublished", async ({
  request,
}) => {
  const { xml, paths } = await readSitemap(request);
  for (const path of [
    "/",
    "/events",
    "/artists",
    "/contact",
    "/privacy",
    "/terms",
    `/${PAGES.standard.slug}`,
    `/events/${EVENTS.concert.slug}`,
    // The venues that events for everyone are at: each has a page (backlog V-3).
    `/venues/${VENUES.open.slug}`,
    `/venues/${JUKE_JOINT.slug}`,
  ]) {
    expect(paths, path).toContain(path);
  }
  for (const path of [
    `/${PAGES.members.slug}`,
    `/${PAGES.someLevels.slug}`,
    `/events/${EVENTS.social.slug}`,
    `/venues/${DRAFT_VENUE.slug}`,
    // A venue only a members-only event names, and two only the members' directory does.
    `/venues/${VENUES.secret.slug}`,
    `/venues/${DIRECTORY.slugs.riverbend}`,
    `/venues/${DIRECTORY.slugs.courthouse}`,
  ]) {
    expect(paths, path).not.toContain(path);
  }
  expect(xml).not.toContain(MEMBERS_ONLY_MARKER);
  expect(xml).not.toContain(DRAFT_MARKER);
  // The blog is hidden (decision 0041).
  expect(paths.filter((path) => path.startsWith("/blog"))).toEqual([]);
});

test("sitemap.xml lists the blog and the posts everyone can see @blog-shown", async ({
  request,
}) => {
  const { xml, paths } = await readSitemap(request);
  expect(paths.filter((path) => path.startsWith("/blog")).sort()).toEqual([
    "/blog",
    ...[POSTS.education, POSTS.public, POSTS.recap].map(({ slug }) => `/blog/${slug}`),
  ]);
  expect(xml).not.toContain(MEMBERS_ONLY_MARKER);
  expect(xml).not.toContain(DRAFT_MARKER);
});

/** Checks where each of the old site's addresses leads: 308 for good, 307 for now. */
async function checkOldAddresses(request: APIRequestContext, blogIsShown: boolean) {
  for (const { source, destination, permanent } of oldAddressRedirects(blogIsShown)) {
    const response = await request.get(source, { maxRedirects: 0 });
    expect(response.status(), source).toBe(permanent ? 308 : 307);
    expect(response.headers().location, source).toBe(destination);
  }
}

test("the old site's addresses lead to their new pages, the blog's home for now", async ({
  request,
}) => {
  await checkOldAddresses(request, false);
});

test("the old site's addresses lead to their new pages, the blog's too @blog-shown", async ({
  request,
}) => {
  await checkOldAddresses(request, true);
});

test("the site has its own icons, not the not-found page", async ({ request }) => {
  for (const [path, type] of [
    ["/favicon.ico", "image/x-icon"],
    ["/apple-icon.png", "image/png"],
    ["/opengraph-image.jpg", "image/jpeg"],
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toBe(type);
  }
});

test("each built-in page describes itself, unlike the site's default", async ({ request }) => {
  const description = async (path: string) => {
    const html = await (await request.get(path)).text();
    return /<meta name="description" content="([^"]+)"/.exec(html)?.[1];
  };
  const fallback = await description("/");
  expect(fallback).toBeTruthy();
  const seen = new Set([fallback]);
  for (const path of [
    "/events",
    "/sponsors",
    "/join",
    "/donate",
    "/artists",
    "/classifieds",
    "/contact",
    "/privacy",
    "/terms",
  ]) {
    const own = await description(path);
    expect(own, path).toBeTruthy();
    expect(seen.has(own), `${path}: ${own}`).toBe(false);
    seen.add(own);
  }
});

test("a link to a page shows the site's name and logo, or the page's own photo", async ({
  page,
  request,
}) => {
  const meta = (key: string) => page.locator(`meta[property="${key}"], meta[name="${key}"]`);

  await page.goto("/");
  await expect(meta("og:site_name")).toHaveAttribute("content", "Ozark Blues Society");
  // One share image, from the site's address as it was built, in the prerendered page and after
  // the request-time render alike.
  await expect(meta("og:image")).toHaveAttribute(
    "content",
    /^http:\/\/localhost:3000\/opengraph-image\.jpg\?/,
  );
  await expect(meta("og:image:alt")).toHaveAttribute(
    "content",
    "The Ozark Blues Society of Northwest Arkansas logo",
  );
  await expect(meta("twitter:card")).toHaveAttribute("content", "summary_large_image");
  await expect(meta("description")).toHaveAttribute("content", /blues shows, jams and events/);

  // A Studio page's intro describes it.
  await page.goto(`/${PAGES.standard.slug}`);
  await expect(meta("description")).toHaveAttribute("content", "E2E intro for the standard page.");
  await expect(meta("og:description")).toHaveAttribute(
    "content",
    "E2E intro for the standard page.",
  );

  // An event's photo, cropped to 1200 x 630 by Sanity's image CDN.
  const eventPath = `/events/${EVENTS.concert.slug}`;
  await page.goto(eventPath);
  await expect(meta("og:title")).toHaveAttribute(
    "content",
    `${EVENTS.concert.title} · Ozark Blues Society`,
  );
  const photo = new RegExp(
    "^https://cdn\\.sanity\\.io/images/e2estandin/[a-z-]+/e2eConcertPhoto1-1600x900\\.jpg" +
      "\\?rect=0,30,1600,840&w=1200&h=630&fit=crop$",
  );
  await expect(meta("og:image")).toHaveAttribute("content", photo);
  await expect(meta("og:image:alt")).toHaveAttribute("content", EVENT_PHOTOS.concert);
  await expect(meta("og:site_name")).toHaveAttribute("content", "Ozark Blues Society");
  await expect(meta("twitter:image")).toHaveAttribute("content", photo);

  // Link previews fetch the page without running it: the tags are in its HTML.
  const html = await (
    await request.get(eventPath, { headers: { "user-agent": "facebookexternalhit/1.1" } })
  ).text();
  expect(html).toMatch(/<meta property="og:image" content="https:\/\/cdn\.sanity\.io\/images\//);
});
