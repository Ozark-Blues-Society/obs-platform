import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sitemapListsPages, welcomesSearchEngines } from "./search-engines";

afterEach(() => {
  vi.unstubAllEnvs();
});

const SITE = "https://ozarkblues.example";

/** A build as next.config.ts marks it: the kind of deploy, SITE_URL's origin, and the switch. */
function build(context: string, siteUrl: string, allowed: string): void {
  vi.stubEnv("DEPLOY_CONTEXT", context);
  vi.stubEnv("SITE_ORIGIN", siteUrl);
  vi.stubEnv("SEARCH_ENGINES_ALLOWED", allowed);
}

describe("welcomesSearchEngines", () => {
  it.each([
    ["production", SITE, "true", true],
    // The test site before launch: production, at an address of its own (decision 0036).
    ["production", SITE, "", false],
    ["production", SITE, "false", false],
    // Production before SITE_URL is set: the sitemap's addresses would be wrong.
    ["production", "", "true", false],
    // Netlify's other kinds of deploy (the develop deploy is a branch deploy), Vercel's preview,
    // and a build on this machine, whatever the switch says.
    ["branch-deploy", SITE, "true", false],
    ["deploy-preview", SITE, "true", false],
    ["preview", SITE, "true", false],
    ["dev", SITE, "true", false],
    ["", SITE, "true", false],
  ])(
    "deploy %j built with SITE_URL %j and the switch %j: %s",
    (context, url, allowed, expected) => {
      build(context, url, allowed);
      expect(welcomesSearchEngines()).toBe(expected);
    },
  );

  it("is off for a production build that never heard of the switch", () => {
    build("production", SITE, "");
    delete process.env.SEARCH_ENGINES_ALLOWED;
    expect(welcomesSearchEngines()).toBe(false);
  });
});

describe("sitemapListsPages", () => {
  it.each([
    ["production", SITE, "true", true],
    ["production", SITE, "", false],
    ["production", "", "true", false],
    // Copies whose robots.txt always turns search engines away: theirs can be checked.
    ["branch-deploy", SITE, "", true],
    ["", "", "", true],
  ])(
    "deploy %j built with SITE_URL %j and the switch %j: %s",
    (context, url, allowed, expected) => {
      build(context, url, allowed);
      expect(sitemapListsPages()).toBe(expected);
    },
  );
});

describe("buildInfo", () => {
  it("spells out its process.env reads, so the build replaces them with values", () => {
    // Read another way (destructuring process.env, say), they can stay unset in the build and
    // when a page renders, and production's robots.txt then turns every search engine away. The
    // other tests set the values by hand, so only this one would notice.
    const source = readFileSync(join(process.cwd(), "lib/env/server.ts"), "utf8");
    expect(source).toMatch(/\bprocess\.env\.DEPLOY_CONTEXT\b/);
    expect(source).toMatch(/\bprocess\.env\.SITE_ORIGIN\b/);
    expect(source).toMatch(/\bprocess\.env\.SEARCH_ENGINES_ALLOWED\b/);
  });
});

describe("next.config.ts", () => {
  /** Loads next.config.ts as a build with these variables, and no others of its own, does. */
  async function load(vars: Record<string, string>) {
    vi.resetModules();
    for (const key of ["CONTEXT", "VERCEL_ENV", "SITE_URL", "ALLOW_SEARCH_ENGINES", "SHOW_BLOG"]) {
      vi.stubEnv(key, vars[key] ?? "");
    }
    return (await import("@/next.config")).default;
  }

  it.each([
    [{ CONTEXT: "production", SITE_URL: `${SITE}/` }, "production", SITE, ""],
    [
      { CONTEXT: "production", SITE_URL: SITE, ALLOW_SEARCH_ENGINES: " true " },
      "production",
      SITE,
      "true",
    ],
    [{ CONTEXT: "production", ALLOW_SEARCH_ENGINES: "false" }, "production", "", ""],
    [{ CONTEXT: "branch-deploy" }, "branch-deploy", "", ""],
    [
      { VERCEL_ENV: "preview", SITE_URL: "http://localhost:3000/join" },
      "preview",
      "http://localhost:3000",
      "",
    ],
    [{}, "", "", ""],
  ])(
    "writes the deploy's kind, the site's address and the switch into the build: %j",
    async (vars, context, origin, allowed) => {
      expect((await load(vars)).env).toEqual({
        DEPLOY_CONTEXT: context,
        SITE_ORIGIN: origin,
        SEARCH_ENGINES_ALLOWED: allowed,
        BLOG_SHOWN: "",
      });
    },
  );

  it("stops the build when the switch is neither true nor false", async () => {
    await expect(load({ CONTEXT: "production", ALLOW_SEARCH_ENGINES: "yes" })).rejects.toThrow(
      "ALLOW_SEARCH_ENGINES must be true",
    );
  });
});
