import { expect, test, type APIResponse, type TestInfo } from "@playwright/test";

// The security headers every answer carries (next.config.ts, docs/security-review.md), checked on
// the built site as visitors get it. The tests use no page, so they run once, in the desktop
// project.
const inDesktop = (testInfo: TestInfo) => testInfo.project.name === "desktop";
const DESKTOP_ONLY = "No page: runs once, in the desktop project";

function expectEverywhereHeaders(response: APIResponse) {
  const headers = response.headers();
  expect(headers["strict-transport-security"]).toBe("max-age=31536000");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-powered-by"], "no X-Powered-By: Next.js").toBeUndefined();
}

test("pages may be framed only by the site itself", async ({ request }, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);

  for (const path of ["/", "/sign-in", "/events"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expectEverywhereHeaders(response);
    expect(response.headers()["content-security-policy"], path).toBe("frame-ancestors 'self'");
    expect(response.headers()["x-frame-options"], path).toBe("SAMEORIGIN");
  }
});

test("answers that aren't pages carry the headers too", async ({ request }, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);

  // A visitor asking for a member's status (a JSON answer) and for a members-only path (the
  // proxy's redirect to sign in).
  const status = await request.get("/api/membership/status");
  expect(status.status()).toBe(401);
  expectEverywhereHeaders(status);

  const account = await request.get("/account", { maxRedirects: 0 });
  expect(account.status()).toBe(307);
  expectEverywhereHeaders(account);
});

test("the Content Studio is left as Sanity ships it, apart from the site-wide headers", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);

  const response = await request.get("/studio", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expectEverywhereHeaders(response);
  expect(response.headers()["content-security-policy"]).toBeUndefined();
  expect(response.headers()["x-frame-options"]).toBeUndefined();
});
