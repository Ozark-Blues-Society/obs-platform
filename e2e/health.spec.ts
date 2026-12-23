import { expect, test } from "@playwright/test";
import { FAKE_API_KEY } from "../lib/mailerlite/fake-api";
import { ZEFFY_TEST_WEBHOOK_SECRET } from "../lib/zeffy/webhook-fixtures";

// GET /api/health on the built site (app/api/health/route.ts): true or false for each service's
// settings as the server has them, never a value. No page, so it runs once, in the desktop project.

test("answers what the running server has, true or false, and never a value", async ({
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");

  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const text = await response.text();
  // Key names and true or false only: no value, and no digit, so no length either.
  expect(text).toMatch(/^\{("[A-Za-z]+":(true|false),)*"[A-Za-z]+":(true|false)\}$/);
  for (const value of [
    FAKE_API_KEY,
    ZEFFY_TEST_WEBHOOK_SECRET,
    "e2e-stand-in-token",
    "e2e-stand-in-write-token",
  ]) {
    expect(text).not.toContain(value);
  }

  // What playwright.config.ts gives the server. CI's build step has none of the MailerLite key,
  // the webhook secret or the write token, so their true shows the answer was made for this
  // request, not once when the site was built.
  expect(JSON.parse(text)).toMatchObject({
    resend: false,
    // EMAIL_FROM is Resend's test sender, onboarding@resend.dev.
    emailFrom: false,
    supabase: true,
    sanity: true,
    sanityReadToken: true,
    sanityWriteToken: true,
    zeffy: false,
    zeffyWebhookSecret: true,
    mailerlite: true,
    // The tests' build isn't production, so its robots.txt turns search engines away.
    searchEngines: false,
  });
});
