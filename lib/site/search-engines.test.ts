import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { welcomesSearchEngines } from "./search-engines";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("welcomesSearchEngines", () => {
  it.each([
    ["production", "https://ozarkblues.example", true],
    // Production before SITE_URL is set (before launch): the sitemap's addresses would be wrong.
    ["production", "", false],
    // Netlify's other kinds of deploy (the develop deploy is a branch deploy), Vercel's preview,
    // and a build on this machine.
    ["branch-deploy", "https://ozarkblues.example", false],
    ["deploy-preview", "https://ozarkblues.example", false],
    ["preview", "https://ozarkblues.example", false],
    ["dev", "https://ozarkblues.example", false],
    ["", "https://ozarkblues.example", false],
  ])("deploy %j built with SITE_URL %j: %s", (context, siteUrl, expected) => {
    vi.stubEnv("DEPLOY_CONTEXT", context);
    vi.stubEnv("SITE_ORIGIN", siteUrl);
    expect(welcomesSearchEngines()).toBe(expected);
  });
});

describe("buildInfo", () => {
  it("spells out both process.env reads, so the build replaces them with values", () => {
    // Read another way (destructuring process.env, say), both can stay unset in the build and
    // when a page renders, and production's robots.txt then turns every search engine away. The
    // other tests set both values by hand, so only this one would notice.
    const source = readFileSync(join(process.cwd(), "lib/env/server.ts"), "utf8");
    expect(source).toMatch(/\bprocess\.env\.DEPLOY_CONTEXT\b/);
    expect(source).toMatch(/\bprocess\.env\.SITE_ORIGIN\b/);
  });
});

describe("next.config.ts", () => {
  it.each([
    [
      { CONTEXT: "production", SITE_URL: "https://ozarkblues.example/" },
      "production",
      "https://ozarkblues.example",
    ],
    [{ CONTEXT: "branch-deploy" }, "branch-deploy", ""],
    [
      { VERCEL_ENV: "preview", SITE_URL: "http://localhost:3000/join" },
      "preview",
      "http://localhost:3000",
    ],
    [{}, "", ""],
  ])(
    "writes the deploy's kind and the site's address into the build: %j",
    async (vars, context, origin) => {
      vi.resetModules();
      vi.stubEnv("CONTEXT", "");
      vi.stubEnv("VERCEL_ENV", "");
      vi.stubEnv("SITE_URL", "");
      for (const [key, value] of Object.entries(vars)) vi.stubEnv(key, value);
      const { default: config } = await import("@/next.config");
      expect(config.env).toEqual({ DEPLOY_CONTEXT: context, SITE_ORIGIN: origin });
    },
  );
});
