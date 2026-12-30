// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_PAGES } from "@/lib/site/navigation";
import { listQuery } from "@/sanity/content/gated-query";

const mocks = vi.hoisted(() => ({ listPublicItems: vi.fn(), listVenuePages: vi.fn() }));
vi.mock("@/sanity/content", () => ({ listPublicItems: mocks.listPublicItems }));
vi.mock("@/sanity/content/venue-pages", () => ({ listVenuePages: mocks.listVenuePages }));

const { default: sitemap } = await import("./sitemap");

const ORIGIN = "https://ozarkblues.example";
const UPDATED = "2026-12-01T10:00:00Z";

/** A page, post or event as listPublicItems gives it to a visitor. */
const item = (type: string, slug: string, open: boolean, fields: object = {}) => ({
  _id: `${type}-${slug}`,
  _type: type,
  _updatedAt: UPDATED,
  slug,
  visibility: { audience: open ? "everyone" : "members" },
  access: open ? { allowed: true } : { allowed: false, reason: "members" },
  content: null,
  ...fields,
});

const ITEMS: Record<string, object[]> = {
  page: [item("page", "about-and-volunteer", true), item("page", "venue-directory", false)],
  post: [
    item("post", "fall-fest-recap", true, { publishedAt: "2026-11-30T15:00:00Z" }),
    item("post", "board-minutes", false, { publishedAt: "2026-11-30T15:00:00Z" }),
    // Scheduled: its publishing time hasn't come.
    item("post", "next-year", true, { publishedAt: "2999-01-01T00:00:00Z" }),
  ],
  event: [item("event", "fall-fest", true), item("event", "members-social", false)],
};

/** The pages of the venues that events for everyone are at (backlog V-3, decision 0041). */
const VENUE_PAGES = [
  { slug: "old-mill-music-hall", updatedAt: UPDATED },
  { slug: "the-bluebird-lounge" },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SITE_ORIGIN", ORIGIN);
  mocks.listPublicItems.mockImplementation(async (type: string) => ITEMS[type]);
  mocks.listVenuePages.mockResolvedValue(VENUE_PAGES);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sitemap.xml", () => {
  it("lists the built-in pages, then the pages, posts and events everyone can see, then the venues", async () => {
    vi.stubEnv("BLOG_SHOWN", "true");
    expect((await sitemap()).map((entry) => entry.url)).toEqual([
      ...BUILT_IN_PAGES.map((path) => `${ORIGIN}${path}`),
      `${ORIGIN}/about-and-volunteer`,
      `${ORIGIN}/blog/fall-fest-recap`,
      `${ORIGIN}/events/fall-fest`,
      `${ORIGIN}/venues/old-mill-music-hall`,
      `${ORIGIN}/venues/the-bluebird-lounge`,
    ]);
    expect(mocks.listVenuePages).toHaveBeenCalledWith();
  });

  it("leaves the blog out while it's hidden, and doesn't read its posts", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls.filter((url) => url.includes("/blog"))).toEqual([]);
    expect(urls).toContain(`${ORIGIN}/events/fall-fest`);
    expect(urls).toContain(`${ORIGIN}/artists`);
    expect(urls).toHaveLength(BUILT_IN_PAGES.length - 1 + 4);
    expect(mocks.listPublicItems.mock.calls.map(([type]) => type)).toEqual(["page", "event"]);
  });

  it("gives each Studio item the time it last changed", async () => {
    const entries = await sitemap();
    expect(entries.find((entry) => entry.url.endsWith("/events/fall-fest"))?.lastModified).toBe(
      UPDATED,
    );
    expect(entries.find((entry) => entry.url === `${ORIGIN}/contact`)).toEqual({
      url: `${ORIGIN}/contact`,
    });
    expect(entries.filter((entry) => entry.url.includes("/venues/"))).toEqual([
      { url: `${ORIGIN}/venues/old-mill-music-hall`, lastModified: UPDATED },
      { url: `${ORIGIN}/venues/the-bluebird-lounge` },
    ]);
  });

  it("reads as a visitor, asking for items for everyone", async () => {
    vi.stubEnv("BLOG_SHOWN", "true");
    await sitemap();
    const filter = 'visibility.audience == "everyone"';
    expect(mocks.listPublicItems.mock.calls).toEqual([
      ["page", "{ _id }", { filter }],
      ["post", "{ _id }", { filter }],
      ["event", "{ _id }", { filter }],
    ]);
    // The query leaves out members-only items before the check on each one.
    const documents = ["everyone", "members", "levels"].map((audience) => ({
      _id: `page-${audience}`,
      _type: "page",
      slug: { _type: "slug", current: audience },
      visibility: { _type: "visibility", audience, levels: ["artist"] },
    }));
    const query = listQuery("page", "{ _id }", { filter });
    const found = await (
      await evaluate(parse(query), { dataset: documents, params: { memberLevel: null } })
    ).get();
    expect(found.map((page: { slug: string }) => page.slug)).toEqual(["everyone"]);
  });

  it("is empty on the production deploy until search engines are welcome", async () => {
    vi.stubEnv("DEPLOY_CONTEXT", "production");
    vi.stubEnv("SEARCH_ENGINES_ALLOWED", "");
    expect(await sitemap()).toEqual([]);
    expect(mocks.listPublicItems).not.toHaveBeenCalled();
    expect(mocks.listVenuePages).not.toHaveBeenCalled();

    vi.stubEnv("SEARCH_ENGINES_ALLOWED", "true");
    expect((await sitemap()).map((entry) => entry.url)).toContain(`${ORIGIN}/events/fall-fest`);
  });

  it("uses this machine's address for a build without SITE_URL", async () => {
    vi.stubEnv("SITE_ORIGIN", "");
    expect((await sitemap())[0]?.url).toBe("http://localhost:3000/");
  });
});
