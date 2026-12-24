// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";
import { primaryDomainRedirect } from "./primary-domain";
import { OLD_ADDRESSES } from "./redirects";

// Placeholders, as in the launch runbook: the real domains are never written here (decision 0032).
const PRIMARY = "https://primary.example.org";
const OTHER_DOMAINS = [
  "alias-one.example.org",
  "www.alias-one.example.org",
  "alias-two.example.com",
  "www.alias-two.example.com",
];

/** A request for `address`, whose Host header says the same unless `host` is given. */
function visit(address: string, host = new URL(address).host): NextRequest {
  return new NextRequest(address, { headers: { host } });
}

/** Where the request is sent, as "301 <address>", or null when it stays. */
function sentTo(request: NextRequest): string | null {
  const response = primaryDomainRedirect(request);
  return response && `${response.status} ${response.headers.get("location")}`;
}

beforeEach(() => {
  vi.stubEnv("DEPLOY_CONTEXT", "production");
  vi.stubEnv("SITE_ORIGIN", PRIMARY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("primaryDomainRedirect", () => {
  it.each(OTHER_DOMAINS)("sends %s to the same page on the primary domain", (domain) => {
    expect(sentTo(visit(`https://${domain}/`))).toBe(`301 ${PRIMARY}/`);
    expect(sentTo(visit(`https://${domain}/events?month=2027-01`))).toBe(
      `301 ${PRIMARY}/events?month=2027-01`,
    );
  });

  it.each(OTHER_DOMAINS)("keeps the old site's addresses on the way from %s", (domain) => {
    // next.config.ts then redirects each to its new page, whatever the domain (redirects.test.ts).
    for (const { source } of OLD_ADDRESSES) {
      expect(sentTo(visit(`https://${domain}${source}`))).toBe(`301 ${PRIMARY}${source}`);
    }
  });

  it.each([
    "primary.example.org",
    // Netlify redirects this one itself.
    "www.primary.example.org",
    // The production deploy's own addresses, where it's checked before the domains point to it.
    "a-site.netlify.app",
    "0123456789abcdef--a-site.netlify.app",
    "a-site.vercel.app",
  ])("leaves %s alone", (host) => {
    expect(sentTo(visit(`https://${host}/events`, host))).toBeNull();
  });

  it("can't loop with Netlify's own redirect when SITE_URL has a www the primary domain hasn't", () => {
    vi.stubEnv("SITE_ORIGIN", "https://www.primary.example.org");
    expect(sentTo(visit(`${PRIMARY}/events`))).toBeNull();
    expect(sentTo(visit("https://alias-one.example.org/events"))).toBe(
      "301 https://www.primary.example.org/events",
    );
  });

  it("never sends the primary domain to itself when a server rewrites the host", () => {
    expect(sentTo(visit("https://internal.example.net/events", "primary.example.org"))).toBeNull();
    expect(sentTo(visit("https://internal.example.net/", "PRIMARY.example.org:443"))).toBeNull();
    expect(sentTo(visit(`${PRIMARY}/events`, "internal.example.net"))).toBeNull();
    // `next start` gives every request its own address, so the Host header decides there.
    expect(sentTo(visit("http://localhost:3000/events", "alias-one.example.org"))).toBe(
      `301 ${PRIMARY}/events`,
    );
  });

  it("goes by the address when there's no Host header", () => {
    expect(sentTo(new NextRequest("https://alias-one.example.org/join"))).toBe(
      `301 ${PRIMARY}/join`,
    );
    expect(sentTo(new NextRequest(`${PRIMARY}/join`))).toBeNull();
  });

  it("reads a path that looks like an address as a path", () => {
    expect(sentTo(visit("https://alias-one.example.org//elsewhere.example/x"))).toBe(
      `301 ${PRIMARY}//elsewhere.example/x`,
    );
  });

  it.each(OTHER_DOMAINS)("lets Let's Encrypt check %s for its certificate", (domain) => {
    expect(sentTo(visit(`https://${domain}/.well-known/acme-challenge/a-token`))).toBeNull();
  });

  it.each([
    ["the develop deploy", "branch-deploy", PRIMARY],
    ["a build on this machine", "", PRIMARY],
    ["production before SITE_URL is set", "production", ""],
  ])("does nothing on %s", (_deploy, context, siteOrigin) => {
    vi.stubEnv("DEPLOY_CONTEXT", context);
    vi.stubEnv("SITE_ORIGIN", siteOrigin);
    expect(sentTo(visit("https://alias-one.example.org/events"))).toBeNull();
  });
});

describe("proxy", () => {
  it("changes the domain first, then looks at the session", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

    const elsewhere = await proxy(visit("https://alias-one.example.org/account"));
    expect(elsewhere.status).toBe(301);
    expect(elsewhere.headers.get("location")).toBe(`${PRIMARY}/account`);

    const home = await proxy(visit(`${PRIMARY}/account`));
    expect(home.status).toBe(307);
    expect(home.headers.get("location")).toBe(`${PRIMARY}/sign-in?next=%2Faccount`);
  });
});
