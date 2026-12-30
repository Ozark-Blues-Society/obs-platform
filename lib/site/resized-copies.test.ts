// @vitest-environment node
import { readFileSync } from "node:fs";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { updateSession } from "@/lib/supabase/proxy";
import { config, proxy } from "@/proxy";

vi.mock("@/lib/supabase/proxy", () => ({
  updateSession: vi.fn(async () => new Response("the session was looked at")),
}));

const SITE = "https://site.example.org";
const LOGO = "/_next/static/media/obs-logo-white.13s7b64p3-l-6.png";
const PHOTO = "/artists/00000000-0000-4000-8300-000000000001/photo";

const runsFor = (path: string) => unstable_doesMiddlewareMatch({ config, url: SITE + path });

/** What someone who asks this address for these pictures at another size gets. */
async function ask(address: string, ...pictures: string[]): Promise<string> {
  const query = pictures.map((picture) => `url=${encodeURIComponent(picture)}&`).join("");
  const path = `${address}?${query}w=640&q=75`;
  if (!runsFor(path)) return "whatever there is: the proxy doesn't run";
  const response = await proxy(new NextRequest(SITE + path));
  expect(updateSession).not.toHaveBeenCalled();
  if (response.headers.get("x-middleware-next") === "1") return "the copy";
  return `${response.status} ${await response.text()}`.trim();
}

// The spellings that each gave a resized copy on the develop branch deploy on 2026-12-30.
it.each([
  "/_next/image",
  "/_next/image/",
  "//_next/image",
  "/_next//image",
  "/%5Fnext/image",
  "/_next/%69mage",
  "/.netlify/images",
  "/.netlify/images/",
  "//.netlify/images",
  "/.netlify//images",
  "/%2Enetlify/images",
  "/.netlify%2fimages%2F",
  "/.netlify/./images",
  "/.netlify/images/x.png/%2e%2e",
])("%s gives the logo at another size, and never an artist's photo", async (address) => {
  expect(await ask(address, LOGO)).toBe("the copy");
  expect(await ask(address, PHOTO)).toBe("404");
});

it.each([
  ["another picture on the site", "/apple-icon.png"],
  ["the photo's address as the pages have it", `${PHOTO}?v=12345678&size=small`],
  ["the whole address", SITE + PHOTO],
  ["two slashes", `/${PHOTO}`],
  ["no slash", PHOTO.slice(1)],
  ["a way out of the built-in pictures", `/_next/static/media/../../..${PHOTO}`],
  ["the same, encoded", `/_next/static/media/%2e%2e%2f%2e%2e%2f%2e%2e${PHOTO}`],
  ["the logo with more after it", `${LOGO}/../../../..${PHOTO}`],
  ["the logo with more before it", `${PHOTO}?v=${LOGO}`],
  ["nothing", ""],
])("refuses %s", async (_what, picture) => {
  expect(await ask("/_next/image", picture)).toBe("404");
});

it("refuses two pictures, in either order, and none", async () => {
  expect(await ask("/_next/image", LOGO, PHOTO)).toBe("404");
  expect(await ask("/_next/image", PHOTO, LOGO)).toBe("404");
  expect(await ask("/_next/image")).toBe("404");
});

// Nothing here can run Netlify's rules, so this only keeps the rule from being dropped or reworded.
it("has netlify.toml answer the third address, which the proxy can't guard, with a 404", () => {
  const rule = '[[redirects]]\n  from = "/_ipx/*"\n  to = "/404"\n  status = 404\n  force = true\n';
  expect(readFileSync("netlify.toml", "utf8")).toContain(rule);
});

it("leaves every other address to the session check, and static files alone", async () => {
  for (const path of ["/", "/artists", PHOTO, "/account?url=%2Fevents", "/%E0%A4%A/x", "/a.b/c"]) {
    vi.mocked(updateSession).mockClear();
    expect(runsFor(path), path).toBe(true);
    await proxy(new NextRequest(SITE + path));
    expect(updateSession, path).toHaveBeenCalledOnce();
  }
  for (const path of [
    LOGO,
    "/_next/static/chunks/a-1.js",
    "/favicon.ico",
    "/apple-icon.png",
    "/opengraph-image.jpg",
    "/email/obs-logo.png",
    "/robots.txt",
    "/sitemap.xml",
  ]) {
    expect(runsFor(path), path).toBe(false);
  }
});
