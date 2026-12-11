import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { formatSocietyDate, formatSocietyLongDate } from "../lib/society-time";
import { offlineMembershipPayment } from "../lib/zeffy/fixtures";
import { ZEFFY_LEVEL_MAPPING } from "../lib/zeffy/level-mapping";
import { oneYearAfter, parseMembershipPayment } from "../lib/zeffy/membership";
import { SOCIETY_TIME_ZONE } from "../sanity/schemas/options";
import { deleteMailerLiteRecords } from "./support/mailerlite";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { SUPABASE_URL, secretKey } from "./support/supabase-auth";

// A member's page on the members screen, and recording a check or cash payment there (backlog
// A-1), against the local stack with the synthetic fixture staff. ZEFFY_API_KEY is empty here
// (playwright.config.ts), as it is locally and in CI, so every payment recorded waits "not in Zeffy
// yet": lib/zeffy/offline-payments.test.ts covers the writes to Zeffy. Each test makes a member of
// its own (through the service role), with a last name nobody else has, and deletes them and their
// payments when it's done.
const MANAGER = "jordan.ellis@example.com";
const MODERATOR = "dale.ramsey@example.com";
const LIST = "/admin/members";
const ADDRESS_PREFIX = "admin-member-payments.";
const DAY = 24 * 60 * 60 * 1000;

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = (): SupabaseClient => createClient(SUPABASE_URL, secretKey(), NO_SESSION);

// What this worker's tests made, deleted when they're done. Only these: tests in other workers may
// still be using theirs.
const made: string[] = [];

test.afterAll(async () => {
  const db = admin();
  if (made.length > 0) {
    // The payments first: deleting a member keeps their payments, with no member, and these would
    // wait on everyone's list of payments not in Zeffy.
    const { error } = await db.from("payments").delete().in("profile_id", made);
    if (error) throw new Error(`Deleting the test payments failed: ${error.message}`);
  }
  for (const id of made) await db.auth.admin.deleteUser(id);
  // Recording a payment synced the member's MailerLite groups (to the stand-in).
  await deleteMailerLiteRecords(db, { profileIds: made, addressPrefix: ADDRESS_PREFIX });
});

/** A last name of this test's own: letters only, so the search finds it as one word. */
const lastNameOf = (testInfo: TestInfo) =>
  `Zz${testInfo.project.name}${randomBytes(3).toString("hex").replace(/\d/g, "q")}`;

/** Makes a member at the Band level whose membership ends in `expiresInDays`. */
async function makeMember(
  testInfo: TestInfo,
  first: string,
  lastName: string,
  expiresInDays = 200,
) {
  const db = admin();
  const email = `${ADDRESS_PREFIX}${testInfo.project.name}.${randomBytes(4).toString("hex")}@example.com`;
  const { data, error } = await db.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { first_name: first, last_name: lastName },
  });
  expect(error, `making ${first}: ${error?.message}`).toBeNull();
  const id = data.user!.id;
  made.push(id);
  const expiresAt = new Date(Date.now() + expiresInDays * DAY);
  const { error: updateError } = await db
    .from("profiles")
    .update({
      level: "band",
      expires_at: expiresAt.toISOString(),
      status: "active",
      joined_at: new Date(expiresAt.getTime() - 2 * 365 * DAY).toISOString(),
    })
    .eq("id", id);
  expect(updateError, `recording ${first}'s membership`).toBeNull();
  return { id, email, expiresAt };
}

async function signIn(page: Page, email: string, path: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(path)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${path.replace(/[?]/g, "\\?")}$`));
}

/** How far the page is wider than the screen: 0 or less when nothing scrolls sideways. */
const overflow = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth - Math.round(window.visualViewport!.width),
  );

test("a visitor is sent to sign in first", async ({ page }) => {
  const path = `${LIST}/00000000-0000-4000-8000-000000000001`;
  await page.goto(path);
  await expect(page).toHaveURL(
    new RegExp(`/sign-in\\?next=${encodeURIComponent(path).replace(/[.]/g, "\\.")}$`),
  );
});

test("staff without the Administrator or Membership Manager role don't get a member's page", async ({
  page,
}, testInfo) => {
  const member = await makeMember(testInfo, "Ada", lastNameOf(testInfo));
  await signIn(page, MODERATOR, `${LIST}/${member.id}`);

  const main = page.getByRole("main");
  await expect(main).toContainText(
    "Only administrators and membership managers can see members’ pages.",
  );
  await expect(main).not.toContainText(member.email);
  await expect(main.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  await expect(main.getByRole("table")).toHaveCount(0);
});

test("an address that isn't a member's page is a page not found, in the admin menu", async ({
  page,
}) => {
  await signIn(page, MANAGER, `${LIST}/00000000-0000-4000-8000-00000000dead`);
  await expectAdminNotFound(page);

  await page.goto(`${LIST}/not-a-member`);
  await expectAdminNotFound(page);
});

/** The admin's own 404 page (app/admin/not-found.tsx): the admin menu, not the site's chrome. */
async function expectAdminNotFound(page: Page) {
  // The heading: after the sign-in's redirect, Next.js's route announcer says the page's title too.
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page).toHaveTitle("Page not found · Ozark Blues Society");
  await expect(
    page.getByRole("navigation", { name: "Admin" }).getByRole("link", {
      name: "Members",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  await expect(
    page.getByRole("main").getByRole("link", { name: "Back to the member list" }),
  ).toHaveAttribute("href", LIST);
}

test("a membership manager records a cash payment: the year is added at once, and it waits for Zeffy", async ({
  page,
}, testInfo) => {
  const lastName = lastNameOf(testInfo);
  const ada = await makeMember(testInfo, "Ada", lastName);
  const name = `Ada ${lastName}`;
  const newExpiry = oneYearAfter(ada.expiresAt);

  // The list links to the member's page, which is fetched only when someone opens it.
  const memberPageRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === `${LIST}/${ada.id}`) {
      memberPageRequests.push(request.url());
    }
  });
  await signIn(page, MANAGER, `${LIST}?q=${lastName.toLowerCase()}`);
  const link = page.getByRole("table", { name: "Member list" }).getByRole("link", { name });
  await link.hover();
  await page.waitForTimeout(1_500);
  expect(memberPageRequests).toEqual([]);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${LIST}/${ada.id}$`));
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("table", { name: "Payments, newest first" })).toContainText(
    "No payments yet.",
  );

  // A form sent without saying how it was paid is refused, and records nothing.
  const record = page.getByRole("region", { name: "Record a check or cash payment" });
  await expect(record.getByRole("combobox", { name: "Level it pays for" })).toHaveValue("band");
  await record.getByRole("button", { name: "Record payment" }).click();
  await expect(record.getByRole("alert")).toHaveText("Choose check or cash.");
  await expect(record.getByRole("group", { name: "Paid by" })).toHaveAccessibleDescription(
    "Choose check or cash.",
  );

  await record.getByRole("radio", { name: "Cash" }).check();
  await record.getByRole("button", { name: "Record payment" }).click();
  const status = record.getByRole("status");
  await expect(status).toContainText(
    `Recorded: a cash payment of $50.00 (Band) from ${name}, paid`,
  );
  await expect(status).toContainText(
    `Their membership now runs until ${formatSocietyLongDate(newExpiry)}. It isn't in Zeffy ` +
      "yet: The website isn't connected to Zeffy yet. The website tries again every night.",
  );
  await expect(record.getByRole("alert")).toHaveCount(0);
  // Ready for the next payment.
  await expect(record.getByRole("radio", { name: "Cash" })).not.toBeChecked();

  // The page shows the payment, waiting for Zeffy, and the new expiry.
  const payments = page.getByRole("table", { name: "Payments, newest first" });
  await expect(payments.getByRole("row")).toHaveCount(2);
  const row = payments.getByRole("row").nth(1);
  await expect(row).toContainText("Cash$50.00Band");
  await expect(row).toContainText(
    "Not in Zeffy yetThe website isn't connected to Zeffy yet.Jordan Ellis",
  );
  await expect(page.locator("dt:text-is('Membership until') + dd")).toHaveText(
    formatSocietyDate(newExpiry),
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // Recorded as the manager, at the level's dues, with the year, not in Zeffy yet, and why.
  const db = admin();
  const { data: manager } = await db.from("profiles").select("id").eq("email", MANAGER).single();
  const { data: rows, error } = await db
    .from("payments")
    .select(
      "kind, amount_cents, level, period_end, in_zeffy, zeffy_error, recorded_by, welcome_due",
    )
    .eq("profile_id", ada.id);
  expect(error).toBeNull();
  expect(rows).toHaveLength(1);
  expect(rows![0]).toMatchObject({
    kind: "cash",
    amount_cents: 5000,
    level: "band",
    in_zeffy: false,
    zeffy_error: "not_connected",
    recorded_by: manager!.id,
    welcome_due: false,
  });
  expect(Date.parse(rows![0].period_end)).toBe(newExpiry.getTime());
  const { data: profile } = await db
    .from("profiles")
    .select("expires_at")
    .eq("id", ada.id)
    .single();
  expect(Date.parse(profile!.expires_at)).toBe(newExpiry.getTime());

  // The member list shows it among the payments not in Zeffy yet.
  await page.getByRole("link", { name: "Back to the member list" }).click();
  await expect(page).toHaveURL(new RegExp(`${LIST}$`));
  const waiting = page.getByRole("table", {
    name: "Check and cash payments not in Zeffy yet, oldest first",
  });
  const waitingRow = waiting.getByRole("row").filter({ hasText: name });
  await expect(waitingRow).toContainText("Cash");
  await expect(waitingRow).toContainText("BandThe website isn't connected to Zeffy yet.");
  await expect(waitingRow.getByRole("link", { name })).toHaveAttribute("href", `${LIST}/${ada.id}`);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // Once Zeffy has it, with two records on the website (record_offline_payment_in_zeffy's
  // 'conflict'), it's listed under its own heading and no longer counted as not in Zeffy.
  const { error: conflictError } = await db
    .from("payments")
    .update({ in_zeffy: true, zeffy_error: "conflict" })
    .eq("profile_id", ada.id);
  expect(conflictError).toBeNull();
  await page.reload();
  const twoRecordsRow = page
    .getByRole("table", { name: "Check and cash payments with two records, oldest first" })
    .getByRole("row")
    .filter({ hasText: name });
  await expect(twoRecordsRow).toContainText("Cash");
  await expect(twoRecordsRow).toContainText("Band");
  await expect(waiting.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a payment recorded in Zeffy by hand for a check waiting there, flagged first, is linked to the check", async ({
  page,
}, testInfo) => {
  const lastName = lastNameOf(testInfo);
  const hal = await makeMember(testInfo, "Hal", lastName);
  const name = `Hal ${lastName}`;
  const newExpiry = oneYearAfter(hal.expiresAt);

  // The check, recorded on the member's page, waits for Zeffy.
  await signIn(page, MANAGER, `${LIST}/${hal.id}`);
  const record = page.getByRole("region", { name: "Record a check or cash payment" });
  await record.getByRole("radio", { name: "Check" }).check();
  await record.getByRole("button", { name: "Record payment" }).click();
  await expect(record.getByRole("status")).toContainText(
    `Their membership now runs until ${formatSocietyLongDate(newExpiry)}.`,
  );

  // A volunteer records it in Zeffy by hand. It reached the website while its rate wasn't in the
  // level mapping, so it went to the review list, as the webhook flags it; the rate is mapped now.
  const zeffyId = `e2e-by-hand-${randomBytes(6).toString("hex")}`;
  const paid = Math.floor(Date.now() / 1000) - 60;
  const band = ZEFFY_LEVEL_MAPPING.find((mapping) => mapping.level === "band")!;
  const parsed = parseMembershipPayment({
    ...offlineMembershipPayment,
    id: zeffyId,
    created: paid,
    amount: 5000,
    campaign_id: band.campaignId,
    buyer: {
      ...offlineMembershipPayment.buyer,
      email: hal.email,
      first_name: "Hal",
      last_name: lastName,
    },
    items: [
      {
        ...offlineMembershipPayment.items[0],
        amount: 5000,
        rate_id: band.rateId,
        rate_title: "Band",
      },
    ],
  });
  if (!parsed.ok) throw new Error(`The test payment can't be read: ${parsed.problem}`);
  const db = admin();
  const { data: flagged, error } = await db.rpc("flag_zeffy_payment", {
    p_zeffy_payment_id: zeffyId,
    p_reason: "unmapped_rate",
    p_profile_id: hal.id,
    p_level: null,
    p_amount_cents: 5000,
    p_currency: "usd",
    p_paid_at: new Date(paid * 1000).toISOString(),
    p_zeffy_details: parsed.payment,
  });
  expect(error, `flagging the payment: ${error?.message}`).toBeNull();
  expect((flagged as { outcome: string }[])[0].outcome).toBe("flagged");
  const payments = page.getByRole("table", { name: "Payments, newest first" });
  await page.reload();
  await expect(payments).toContainText("Waiting for review");
  await expect(payments).toContainText("Not in Zeffy yet");

  await page.goto("/admin/payments");
  const card = page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: new RegExp(`^${name} — `) }) });
  await card.getByRole("button", { name: "Process again" }).click();
  const until = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: SOCIETY_TIME_ZONE,
  });
  await expect(page.getByRole("status").filter({ hasText: "check or cash payment" })).toHaveText(
    "That payment is the check or cash payment recorded on the member's page that wasn't in " +
      "Zeffy yet: the website has marked it as in Zeffy, without extending the membership a " +
      `second time. The membership runs until ${until.format(newExpiry)}.`,
  );
  await expect(card).toHaveCount(0);

  // The member's page: one payment, the check, in Zeffy now, and the year it added.
  await page.goto(`${LIST}/${hal.id}`);
  await expect(payments.getByRole("row")).toHaveCount(2);
  await expect(payments.getByRole("row").nth(1)).toContainText(
    `Check$50.00Band${formatSocietyDate(newExpiry)}In ZeffyJordan Ellis`,
  );
  await expect(page.locator("dt:text-is('Membership until') + dd")).toHaveText(
    formatSocietyDate(newExpiry),
  );
  const { data: rows } = await db
    .from("payments")
    .select("kind, zeffy_payment_id, in_zeffy, period_end, review_reason, review_outcome")
    .eq("profile_id", hal.id);
  expect(rows).toHaveLength(1);
  expect(rows![0]).toMatchObject({
    kind: "check",
    zeffy_payment_id: zeffyId,
    in_zeffy: true,
    review_reason: "unmapped_rate",
    review_outcome: "reprocessed",
  });
  expect(Date.parse(rows![0].period_end)).toBe(newExpiry.getTime());
});
