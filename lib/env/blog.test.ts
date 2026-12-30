// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blogIsShown, leadsToHiddenBlog } from "./blog";

afterEach(() => vi.unstubAllEnvs());

describe("blogIsShown", () => {
  it("is off unless the build turned it on", () => {
    expect(blogIsShown()).toBe(false);
    for (const [value, shown] of [
      ["", false],
      ["false", false],
      ["true", true],
    ] as const) {
      vi.stubEnv("BLOG_SHOWN", value);
      expect(blogIsShown(), JSON.stringify(value)).toBe(shown);
    }
  });

  it("spells out its process.env reads, so the build replaces them with values", () => {
    // Read another way, they stay unset in the browser and wherever a page renders later, so pages
    // made by the build and pages made at request time disagree. The other tests set the values by
    // hand, so only this one would notice.
    const source = readFileSync(join(process.cwd(), "lib/env/blog.ts"), "utf8");
    expect(source).toMatch(/\bprocess\.env\.BLOG_SHOWN\b/);
    expect(source).toMatch(/\bprocess\.env\.SITE_ORIGIN\b/);
  });
});

describe("leadsToHiddenBlog", () => {
  const SITE = "https://ozarkblues.example";
  const BLOG = [
    "/blog",
    "/blog/",
    "/blog/fall-fest-recap",
    "/blog?category=recap",
    "/blog#newsletter",
    "/Blog",
    `${SITE}/blog`,
    `${SITE}/blog/fall-fest-recap`,
  ];
  const ELSEWHERE = [
    "/",
    "/events",
    "/blogroll",
    "/events/blog",
    `${SITE}/events`,
    "https://band.example/blog",
    `${SITE}.elsewhere.example/blog`,
    "mailto:blog@ozarkblues.example",
  ];

  it("knows the blog's addresses, with the site's own address in front or not", () => {
    vi.stubEnv("SITE_ORIGIN", SITE);
    for (const href of BLOG) expect(leadsToHiddenBlog(href), href).toBe(true);
    for (const href of ELSEWHERE) expect(leadsToHiddenBlog(href), href).toBe(false);
  });

  it("says no to every address while the blog is shown", () => {
    vi.stubEnv("SITE_ORIGIN", SITE);
    vi.stubEnv("BLOG_SHOWN", "true");
    for (const href of [...BLOG, ...ELSEWHERE]) expect(leadsToHiddenBlog(href), href).toBe(false);
  });
});

describe("next.config.ts", () => {
  /** Loads next.config.ts as a build with this SHOW_BLOG does. */
  async function load(value: string) {
    vi.resetModules();
    vi.stubEnv("SHOW_BLOG", value);
    return (await import("@/next.config")).default;
  }

  it.each([
    ["", ""],
    ["false", ""],
    [" true ", "true"],
  ])("writes SHOW_BLOG %j into the build as %j", async (value, written) => {
    expect((await load(value)).env?.BLOG_SHOWN).toBe(written);
  });

  it("answers the blog's and the digest's addresses with the 404 page while it's hidden", async () => {
    expect(await (await load("")).rewrites?.()).toEqual({
      beforeFiles: [
        { source: "/blog/:path*", destination: "/404/hidden" },
        { source: "/admin/digest", destination: "/404/hidden" },
      ],
    });
    expect(await (await load("true")).rewrites?.()).toEqual({ beforeFiles: [] });
  });

  it("stops the build when SHOW_BLOG is neither true nor false", async () => {
    await expect(load("yes")).rejects.toThrow("SHOW_BLOG must be true");
  });
});
