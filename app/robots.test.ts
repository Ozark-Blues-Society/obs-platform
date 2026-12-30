import { afterEach, describe, expect, it, vi } from "vitest";
import { calendarHref } from "@/lib/events/calendar-params";
import robots, { KEEP_OUT } from "./robots";

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Whether a path matches a rule, as robots.txt rules without * or $ match: by its start. */
const keptOut = (path: string) => KEEP_OUT.some((rule) => path.startsWith(rule));

describe("robots.txt", () => {
  it("turns every search engine away from a copy of the site that isn't production", () => {
    vi.stubEnv("DEPLOY_CONTEXT", "branch-deploy");
    vi.stubEnv("SITE_ORIGIN", "https://ozarkblues.example");
    vi.stubEnv("SEARCH_ENGINES_ALLOWED", "true");
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("turns them away from production too, until ALLOW_SEARCH_ENGINES is on", () => {
    vi.stubEnv("DEPLOY_CONTEXT", "production");
    vi.stubEnv("SITE_ORIGIN", "https://ozarkblues.example");
    vi.stubEnv("SEARCH_ENGINES_ALLOWED", "");
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("then lets them into production, except the private parts, and names the sitemap", () => {
    vi.stubEnv("DEPLOY_CONTEXT", "production");
    vi.stubEnv("SITE_ORIGIN", "https://ozarkblues.example");
    vi.stubEnv("SEARCH_ENGINES_ALLOWED", "true");
    expect(robots()).toEqual({
      rules: { userAgent: "*", disallow: KEEP_OUT },
      sitemap: "https://ozarkblues.example/sitemap.xml",
    });
  });

  it("keeps them out of pages behind a sign-in, the Studio and the calendar's months", () => {
    for (const path of [
      "/account",
      "/account/listings",
      "/admin/members",
      "/api/membership/status",
      "/auth/confirm?token_hash=x",
      "/files/00000000-0000-4000-8000-000000000000",
      "/join/thanks",
      "/studio",
      "/studio/structure",
      calendarHref("2027-01", "month", "all"),
      calendarHref("9999-11", "list", "jam"),
    ]) {
      expect(keptOut(path), path).toBe(true);
    }
  });

  it("leaves them the public pages, the calendar itself and every event's page", () => {
    for (const path of [
      "/",
      "/events",
      "/events?view=list",
      "/events/fall-fest",
      "/blog",
      "/blog/fall-fest-recap",
      "/artists",
      "/classifieds",
      "/sponsors",
      "/join",
      "/donate",
      "/contact",
      "/privacy",
      "/terms",
      "/sign-in",
      "/about-and-volunteer",
    ]) {
      expect(keptOut(path), path).toBe(false);
    }
  });
});
