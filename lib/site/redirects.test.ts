// @vitest-environment node
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";
import { RESERVED_PAGE_SLUGS } from "@/sanity/schemas/options";
import { BUILT_IN_PAGES } from "./navigation";
import { OLD_ADDRESS_SLUGS, OLD_ADDRESSES, oldAddressRedirects } from "./redirects";

/** The first parts of the app's own routes: its top-level folders, through route groups. */
function routeSegments(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^[_[@]/.test(entry.name))
    .flatMap((entry) =>
      /^\(.+\)$/.test(entry.name) ? routeSegments(join(dir, entry.name)) : [entry.name],
    );
}

const firstPart = (path: string) => path.split("/")[1]?.toLowerCase() ?? "";
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe("the redirects map", () => {
  it("holds paths from the first /, without a query or a trailing slash, each once", () => {
    for (const { source } of OLD_ADDRESSES) expect(source).toMatch(/^\/[^?#\s]*[^/?#\s]$/);
    const sources = OLD_ADDRESSES.map(({ source }) => source.toLowerCase());
    expect(new Set(sources).size).toBe(sources.length);
  });

  it("never takes an address from the site's own pages", () => {
    const routes = routeSegments(join(process.cwd(), "app"));
    expect(routes).toContain("events");
    for (const { source } of OLD_ADDRESSES) expect(routes, source).not.toContain(firstPart(source));
  });

  it("sends each to a page that exists, never to another old address", () => {
    const sources = new Set(OLD_ADDRESSES.map(({ source }) => source.toLowerCase()));
    for (const { source, destination } of OLD_ADDRESSES) {
      if (destination.startsWith("https://")) continue;
      expect(sources, source).not.toContain(destination.toLowerCase());
      const studioPage =
        destination.split("/").length === 2 &&
        SLUG.test(firstPart(destination)) &&
        !RESERVED_PAGE_SLUGS.includes(firstPart(destination));
      const eventOrPost = /^\/(?:events|blog)\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(destination);
      expect(
        BUILT_IN_PAGES.includes(destination) || studioPage || eventOrPost,
        `${source} → ${destination}`,
      ).toBe(true);
    }
  });

  it("keeps each old address's first part from pages in the Studio, where it would never show", () => {
    expect(OLD_ADDRESS_SLUGS).toEqual([
      ...new Set(OLD_ADDRESSES.map(({ source }) => firstPart(source))),
    ]);
    for (const slug of OLD_ADDRESS_SLUGS) expect(RESERVED_PAGE_SLUGS).toContain(slug);
  });

  it("is what next.config.ts redirects, permanently, with the blog shown", () => {
    expect(oldAddressRedirects(true)).toEqual(
      OLD_ADDRESSES.map(({ source, destination }) => ({ source, destination, permanent: true })),
    );
  });

  it("sends the blog's old addresses home while it's hidden, for now", async () => {
    const hidden = oldAddressRedirects(false);
    // Built without SHOW_BLOG, as here, the blog is hidden (decision 0041).
    expect(await nextConfig.redirects?.()).toEqual(hidden);
    expect(hidden).toEqual(
      OLD_ADDRESSES.map(({ source, destination }) =>
        destination.startsWith("/blog")
          ? { source, destination: "/", permanent: false }
          : { source, destination, permanent: true },
      ),
    );
    expect(hidden).toContainEqual({ source: "/news", destination: "/", permanent: false });
  });
});
