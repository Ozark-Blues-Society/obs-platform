import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { SIGNUP_MESSAGES } from "../lib/newsletter/signup-state";
import { failStandInOnce, putStandInSubscriber, standInSubscriber } from "./support/mailerlite";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// The newsletter signup box at the end of the blog (decision 0015), against the MailerLite stand-in
// (e2e/support/mailerlite-stand-in.mts), whose account uses double opt-in. Each test signs up its
// own address, with the browser project's name in it, so the desktop and phone (390px) runs never
// share one.
//
// A signup goes on only a few seconds after the page appeared (MIN_SECONDS_TO_SIGN_UP), so the
// tests wait that long before sending one. Each signup that goes on is recorded for the daily
// limits (newsletter_signups), and the site-wide limit counts every signup on the stack for a
// day, so each test takes its own back off afterwards: test runs on a long-lived local stack
// never add up to the limit.

// Nothing leaves the machine: the blog's cover photos come from Sanity's CDN, and those requests
// fail at once, as if offline. Loopback stays open for the site and the stand-ins.
test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => route.abort(),
  );
});

/** How long after the page appears a signup may go (MIN_SECONDS_TO_SIGN_UP), plus a margin. */
const TYPING_TIME_MS = 3_300;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** The addresses the running test signed up with, whose records it deletes afterwards. */
let addresses: string[] = [];

const addressFor = (testInfo: TestInfo, name: string) => {
  const address = `newsletter-signup.${testInfo.project.name}.${name}.${randomBytes(4).toString("hex")}@example.com`;
  addresses.push(address);
  return address;
};

const signups = () =>
  createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  }).from("newsletter_signups");

/** How many signups from this address are recorded for today's limits. */
async function recordedSignups(email: string): Promise<number> {
  const { count, error } = await signups()
    .select("id", { count: "exact", head: true })
    .eq("email_hash", sha256(email));
  expect(error).toBeNull();
  return count ?? 0;
}

test.afterEach(async () => {
  const hashes = addresses.map(sha256);
  addresses = [];
  if (hashes.length === 0) return;
  const { error } = await signups().delete().in("email_hash", hashes);
  expect(error).toBeNull();
});

const signupBox = (page: Page) => page.getByRole("region", { name: "Get the blog in your inbox" });

/** Waits until a signup may go: a few seconds after the page appeared at `shownAt`. */
async function waitToSignUp(page: Page, shownAt: number) {
  const wait = TYPING_TIME_MS - (Date.now() - shownAt);
  if (wait > 0) await page.waitForTimeout(wait);
}

/** The page fits the screen: nothing makes it scroll sideways (the phone project is 390px). */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "pixels the page is wider than the screen").toBeLessThanOrEqual(0);
}

test("a visitor signs up at the end of the blog, and MailerLite asks them to confirm @blog-shown", async ({
  page,
  request,
}, testInfo) => {
  const email = addressFor(testInfo, "new");
  await page.goto("/blog");
  const shownAt = Date.now();

  const box = signupBox(page);
  await expect(box).toContainText(
    "A monthly digest of new posts and upcoming shows. Members get it automatically.",
  );
  await expectNoSidewaysScroll(page);
  // From the keyboard: type the address and press Enter.
  await box.getByLabel("Email address").fill(email);
  await waitToSignUp(page, shownAt);
  await box.getByLabel("Email address").press("Enter");

  await expect(box.getByRole("status")).toHaveText(SIGNUP_MESSAGES.done);
  await expect(box.getByLabel("Email address")).toHaveValue("");
  expect(await standInSubscriber(request, email)).toEqual({
    status: "unconfirmed",
    groups: ["Newsletter"],
    confirmationEmails: 1,
  });
  expect(await recordedSignups(email)).toBe(1);
  await expectNoSidewaysScroll(page);
});

test("the same address signing up again that day is told the same, and MailerLite never hears of it @blog-shown", async ({
  page,
  request,
}, testInfo) => {
  const email = addressFor(testInfo, "again");
  const box = signupBox(page);
  for (const time of ["first", "second"]) {
    await page.goto("/blog");
    const shownAt = Date.now();
    await box.getByLabel("Email address").fill(email);
    await waitToSignUp(page, shownAt);
    await box.getByRole("button", { name: "Subscribe" }).click();

    await expect(box.getByRole("status"), `the ${time} time`).toHaveText(SIGNUP_MESSAGES.done);
    await expect(box.getByRole("alert")).toHaveCount(0);
    expect(await standInSubscriber(request, email)).toEqual({
      status: "unconfirmed",
      groups: ["Newsletter"],
      confirmationEmails: 1,
    });
    // Had the second signup reached MailerLite, it would have failed, and the box said so.
    if (time === "first") await failStandInOnce(request, email, 500);
  }
  expect(await recordedSignups(email)).toBe(1);
});

test("the box says what's wrong with an address, on the field @blog-shown", async ({ page }) => {
  await page.goto("/blog");
  const box = signupBox(page);
  const field = box.getByLabel("Email address");

  await box.getByRole("button", { name: "Subscribe" }).click();
  await expect(box.getByRole("alert")).toHaveText(SIGNUP_MESSAGES.emailMissing);

  await field.fill("ada.quinn@example");
  await box.getByRole("button", { name: "Subscribe" }).click();
  await expect(box.getByRole("alert")).toHaveText(SIGNUP_MESSAGES.emailInvalid);
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveValue("ada.quinn@example");
  await expect(box.getByRole("status")).toBeEmpty();
});

test("someone who unsubscribed is told the same as anyone, and stays unsubscribed @blog-shown", async ({
  page,
  request,
}, testInfo) => {
  const email = addressFor(testInfo, "unsubscribed");
  await page.goto("/blog");
  const shownAt = Date.now();
  await putStandInSubscriber(request, email, { status: "unsubscribed", groups: [] });

  const box = signupBox(page);
  await box.getByLabel("Email address").fill(email);
  await waitToSignUp(page, shownAt);
  await box.getByRole("button", { name: "Subscribe" }).click();

  await expect(box.getByRole("status")).toHaveText(SIGNUP_MESSAGES.done);
  expect(await standInSubscriber(request, email)).toEqual({
    status: "unsubscribed",
    groups: [],
    confirmationEmails: 0,
  });
  // MailerLite was asked: it counts against the address's day.
  expect(await recordedSignups(email)).toBe(1);
});

test("the box says when MailerLite can't take the signup, keeps the address, and takes it the next time @blog-shown", async ({
  page,
  request,
}, testInfo) => {
  const email = addressFor(testInfo, "failing");
  await page.goto("/blog");
  const shownAt = Date.now();
  await failStandInOnce(request, email, 500);

  const box = signupBox(page);
  await box.getByLabel("Email address").fill(email);
  await waitToSignUp(page, shownAt);
  await box.getByRole("button", { name: "Subscribe" }).click();

  await expect(box.getByRole("alert")).toHaveText(SIGNUP_MESSAGES.unavailable);
  await expect(box.getByLabel("Email address")).toHaveValue(email);
  await expect(box.getByLabel("Email address")).not.toHaveAttribute("aria-invalid");
  expect(await standInSubscriber(request, email)).toBeNull();
  // It didn't go, so it doesn't count against the address's day: trying again works.
  expect(await recordedSignups(email)).toBe(0);

  await box.getByRole("button", { name: "Subscribe" }).click();
  await expect(box.getByRole("status")).toHaveText(SIGNUP_MESSAGES.done);
  expect(await standInSubscriber(request, email)).toEqual({
    status: "unconfirmed",
    groups: ["Newsletter"],
    confirmationEmails: 1,
  });
  expect(await recordedSignups(email)).toBe(1);
});
