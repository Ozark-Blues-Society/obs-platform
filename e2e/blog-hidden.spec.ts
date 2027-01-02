import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { PAGES, POSTS } from "./fixtures/sanity-content.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { blockSanity, openSharedPreviewLink } from "./support/sanity";

// The blog hidden behind its one switch (decision 0041), as the site launches: built without
// SHOW_BLOG. Every blog address answers 404 and nothing links to one, though the fixtures' posts are
// still in Sanity and a page has a button to one (fixtures/sanity-content.mts). The tests tagged
// @blog-shown check the site with the blog shown, in a run of their own (support/blog.ts). The home
// page, the sitemap and the old site's addresses are in their own specs.

const ADDRESSES = [
  "/blog",
  "/blog?category=recap",
  `/blog/${POSTS.public.slug}`,
  `/blog/${POSTS.members.slug}`,
  `/blog/${POSTS.scheduled.slug}`,
  "/blog/no-such-post",
  "/blog/2019/old-post",
];

/** A link to the blog, or to the digest made from it, as a path or with an address in front. */
const HIDDEN = /^(?:https?:\/\/[^/]+)?\/(?:blog|admin\/digest)(?:[/?#]|$)/i;

// Photos and logos are on Sanity's image CDN: keep those requests on the machine.
test.beforeEach(async ({ page }) => {
  await blockSanity(page);
});

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

/** The addresses of the links in the page at `path`, in all the HTML the server sends for it. */
async function linksIn(request: APIRequestContext, path: string): Promise<string[]> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  const html = await response.text();
  return [...html.matchAll(/<a\s[^>]*?href="([^"]*)"/g)].map(([, href]) => href!);
}

test("every blog address answers 404, with nothing of the posts", async ({ request }) => {
  for (const path of ADDRESSES) {
    const page = await request.get(path);
    expect(page.status(), path).toBe(404);
    const html = await page.text();
    // The words are in the HTML, so they show in a browser without JavaScript too.
    expect(html, path).toMatch(/<h1[^>]*>Page not found<\/h1>/);
    // What a link in an open page asks for.
    const visit = await request.get(path, { headers: { RSC: "1" } });
    expect(visit.status(), `${path}, from an open page`).toBe(404);
    const sent = `${html}\n${await visit.text()}`;
    for (const { title } of Object.values(POSTS)) expect(sent, path).not.toContain(title);
  }
});

test("someone who follows an old link to a post lands on the 404 page, which offers other places", async ({
  page,
}) => {
  await page.goto(`/blog/${POSTS.public.slug}`);
  await expect(page).toHaveTitle("Page not found · Ozark Blues Society");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(main.getByRole("link", { name: "The events calendar" })).toBeVisible();
  await expect(page.getByRole("link", { name: /blog/i })).toHaveCount(0);

  // A preview from the Studio hides it too.
  await openSharedPreviewLink(page, "/");
  expect((await page.goto(`/blog/${POSTS.public.slug}`))?.status()).toBe(404);
});

test("no page a visitor can reach links to the blog", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url!));
  const paths = new Set(["/", "/sign-in", ...listed.map(({ pathname }) => pathname)]);
  const toTheBlog: string[] = [];
  // A Set's loop reaches what's added on the way, so this follows every link on the site.
  for (const path of paths) {
    for (const href of await linksIn(request, path)) {
      if (HIDDEN.test(href)) toTheBlog.push(`${path} → ${href}`);
      // Files and API routes aren't pages, and members' pages send a visitor to sign in.
      else if (/^\/(?!api\/|account|admin|studio|files\/|.*\.\w+$)/.test(href)) {
        paths.add(href.split(/[?#]/)[0]!);
      }
    }
  }
  expect(toTheBlog).toEqual([]);
  // It went where the fixtures' button to a post is, and through the menus' pages.
  expect([...paths]).toEqual(
    expect.arrayContaining([`/${PAGES.standard.slug}`, "/events", "/classifieds", "/join"]),
  );
});

test("My Account and the admin screens don't link to the blog, and the digest is gone", async ({
  page,
}) => {
  // The fixture administrator (scripts/fixtures/members.mts). Nothing here changes anything.
  await signIn(page, "avery.collins@example.com");
  for (const path of ["/account", "/admin/members", "/admin/roles", "/admin/files"]) {
    const links = await linksIn(page.request, path);
    expect(links.length, path).toBeGreaterThan(0);
    expect(
      links.filter((href) => HIDDEN.test(href)),
      path,
    ).toEqual([]);
  }

  // The digest is made of blog posts and links to them, so it isn't there either.
  expect((await page.goto("/admin/digest"))?.status()).toBe(404);
  await expect(page).toHaveTitle("Page not found · Ozark Blues Society");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
});
