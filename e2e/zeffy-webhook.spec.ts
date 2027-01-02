import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { recurringMembershipPayment } from "../lib/zeffy/fixtures";
import { ZEFFY_LEVEL_MAPPING } from "../lib/zeffy/level-mapping";
import { oneYearAfter } from "../lib/zeffy/membership";
import {
  artistAnswering,
  zeffyEvent,
  ZEFFY_TEST_WEBHOOK_SECRET,
} from "../lib/zeffy/webhook-fixtures";
import { zeffySignatureHeader } from "../lib/zeffy/webhook-signature";
import { deleteMailerLiteRecords } from "./support/mailerlite";
import { clearInbox, emailsTo, MAILPIT_URL } from "./support/mailpit";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// The Zeffy webhook (backlog M-5) on the running app, against the local stack and Mailpit. Zeffy has
// no test mode, so the events are fixtures signed the way Zeffy signs them, with the made-up secret
// the app gets from playwright.config.ts (CLAUDE.md: never a real key). Each test makes its own
// payments and members, with fresh ids and addresses, and deletes them afterwards.
const ADDRESS_PREFIX = "zeffy-webhook.";
const inDesktop = (testInfo: TestInfo) => testInfo.project.name === "desktop";
const DESKTOP_ONLY = "No page: runs once, in the desktop project";
const YEAR_S = 365 * 24 * 60 * 60;

const ARTIST_RATE = ZEFFY_LEVEL_MAPPING.find((mapping) => mapping.level === "artist")!.rateId;

const admin = (): SupabaseClient =>
  createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

// What this worker's tests made, deleted when they're done. Only these: tests in other workers may
// still be using theirs.
const made = { payments: [] as string[], events: [] as string[], emails: [] as string[] };

test.afterAll(async () => {
  const db = admin();
  if (made.payments.length > 0) {
    await db.from("payments").delete().in("zeffy_payment_id", made.payments);
  }
  if (made.events.length > 0) await db.from("zeffy_events").delete().in("id", made.events);
  const members: string[] = [];
  if (made.emails.length > 0) {
    const { data } = await db.from("profiles").select("id").in("email", made.emails);
    for (const { id } of data ?? []) {
      members.push(id);
      await db.auth.admin.deleteUser(id);
    }
  }
  // Each payment applied synced the member's MailerLite groups (to the stand-in).
  await deleteMailerLiteRecords(db, { profileIds: members, addressPrefix: ADDRESS_PREFIX });
});

/** A test's own address. */
function addressFor(testInfo: TestInfo, name: string) {
  const email = `${ADDRESS_PREFIX}${name}.${testInfo.project.name}.${randomUUID().slice(0, 8)}@example.com`;
  made.emails.push(email);
  return email;
}

/** A membership payment for `email`, made a minute ago, with a fresh Zeffy id. */
function membershipPayment(email: string, changes: Record<string, unknown> = {}) {
  const created = Math.floor(Date.now() / 1000) - 60;
  const id = randomUUID();
  made.payments.push(id);
  return {
    ...recurringMembershipPayment,
    id,
    created,
    buyer: { ...recurringMembershipPayment.buyer, email, first_name: "Webb", last_name: "Hooker" },
    recurring: {
      ...recurringMembershipPayment.recurring!,
      current_period_start: created,
      // Later than a year on, so the membership ends exactly then.
      current_period_end: created + YEAR_S + 30 * 24 * 60 * 60,
    },
    ...changes,
  };
}

/** A payment.completed event for `payment`, with a fresh event id. */
function completed(payment: { id: string }) {
  const event = { ...zeffyEvent("payment.completed", payment), id: randomUUID() };
  made.events.push(event.id);
  return event;
}

/** Posts `body` to the webhook as Zeffy would, signed now unless told otherwise. */
function deliver(
  request: APIRequestContext,
  body: string,
  { secret = ZEFFY_TEST_WEBHOOK_SECRET, signedAt = Date.now() / 1000, signedBody = body } = {},
) {
  return request.post("/api/zeffy/webhook", {
    headers: {
      "content-type": "application/json",
      "zeffy-signature": zeffySignatureHeader(signedBody, secret, signedAt),
    },
    data: body,
  });
}

/** The member's profile once it has a level. */
async function profileWithLevel(db: SupabaseClient, email: string) {
  let profile: Record<string, unknown> | null = null;
  await expect
    .poll(
      async () => {
        const { data } = await db
          .from("profiles")
          .select("id, level, expires_at, status, auto_renew, joined_at, first_name, last_name")
          .eq("email", email)
          .maybeSingle();
        profile = data;
        return data?.level ?? null;
      },
      { message: `a membership for ${email}`, timeout: 15_000 },
    )
    .not.toBeNull();
  return profile as unknown as Record<string, string | boolean | null>;
}

/** Waits until the site has processed these events, without an error. */
async function processed(db: SupabaseClient, events: { id: string }[]) {
  const ids = events.map((event) => event.id);
  await expect
    .poll(
      async () => {
        const { data } = await db
          .from("zeffy_events")
          .select("id, processed_at, last_error")
          .in("id", ids);
        return (data ?? []).filter((row) => row.processed_at !== null && row.last_error === null)
          .length;
      },
      { message: "the events processed without an error", timeout: 15_000 },
    )
    .toBe(ids.length);
}

/**
 * An Artist's payment for `email`, which answers the question about the Artist Directory with
 * `answer`, or without one, leaves it blank.
 */
function artistPayment(email: string, answer?: string) {
  return membershipPayment(email, { recurring: null, items: artistAnswering(answer).items });
}

/** The welcome email to `address`, once it has arrived: its HTML. */
async function welcomeEmail(request: APIRequestContext, address: string): Promise<string> {
  let id = "";
  await expect
    .poll(
      async () => {
        const welcome = (await emailsTo(request, address)).find(
          (message) => message.Subject === "Welcome to the Ozark Blues Society",
        );
        id = welcome?.ID ?? "";
        return id;
      },
      { message: `a welcome email to ${address}`, timeout: 15_000 },
    )
    .not.toBe("");
  const response = await request.get(`${MAILPIT_URL}/api/v1/message/${id}`);
  return ((await response.json()) as { HTML: string }).HTML;
}

/** Opens My Account from the welcome email's button, which signs the new member in. */
async function signInFrom(page: Page, html: string) {
  const href = /href="([^"]*\/auth\/confirm\?[^"]*)"/.exec(html)?.[1];
  expect(href, "the welcome email has a sign-in link").toBeTruthy();
  const link = new URL(href!.replaceAll("&amp;", "&"));
  expect(link.searchParams.get("next")).toBe("/account");
  await page.goto(`${link.pathname}${link.search}`);
  await page.getByRole("button", { name: "Finish signing in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

test("a new member's payment makes their account and membership, and the welcome email signs them in", async ({
  page,
  request,
}, testInfo) => {
  const db = admin();
  const email = addressFor(testInfo, "new");
  await clearInbox(request, email);
  const payment = membershipPayment(email);
  const event = completed(payment);

  const response = await deliver(request, JSON.stringify(event));
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ received: true, duplicate: false });

  const profile = await profileWithLevel(db, email);
  expect(profile).toMatchObject({
    level: "individual",
    status: "active",
    auto_renew: true,
    first_name: "Webb",
    last_name: "Hooker",
  });
  expect(new Date(profile.expires_at as string)).toEqual(
    new Date(payment.recurring.current_period_end * 1000),
  );
  expect(new Date(profile.joined_at as string)).toEqual(new Date(payment.created * 1000));
  const { data: recorded } = await db
    .from("payments")
    .select("profile_id, kind, amount_cents, level, review_reason")
    .eq("zeffy_payment_id", payment.id);
  expect(recorded).toEqual([
    {
      profile_id: profile.id,
      kind: "zeffy",
      amount_cents: 3000,
      level: "individual",
      review_reason: null,
    },
  ]);

  // The welcome email's button signs the new member in.
  await signInFrom(page, await welcomeEmail(request, email));
  const card = page.locator("dl").filter({ hasText: "Renewal date" });
  await expect(card.getByText("Individual", { exact: true })).toBeVisible();
  await expect(card.getByText("On", { exact: true })).toBeVisible();

  // Zeffy retries with the same event id and a new signature: nothing happens twice.
  const retry = await deliver(request, JSON.stringify(event), { signedAt: Date.now() / 1000 });
  expect(await retry.json()).toEqual({ received: true, duplicate: true });
  await page.waitForTimeout(1_500);
  const { count } = await db
    .from("payments")
    .select("id", { count: "exact", head: true })
    .eq("zeffy_payment_id", payment.id);
  expect(count).toBe(1);
  const welcomes = (await emailsTo(request, email)).filter(
    (message) => message.Subject === "Welcome to the Ozark Blues Society",
  );
  expect(welcomes).toHaveLength(1);
});

test("a member's early renewal adds a year to their expiry, with no welcome email", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const db = admin();
  const email = addressFor(testInfo, "renewal");
  await clearInbox(request, email);
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  expect(error).toBeNull();
  const expiresAt = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
  expiresAt.setUTCMilliseconds(0);
  await db
    .from("profiles")
    .update({
      level: "artist",
      status: "expiring",
      expires_at: expiresAt.toISOString(),
      joined_at: "2020-05-01T17:00:00Z",
    })
    .eq("id", data.user!.id);
  const payment = membershipPayment(email, {
    recurring: null,
    items: [{ ...recurringMembershipPayment.items[0], rate_id: ARTIST_RATE, rate_title: "Artist" }],
  });

  expect((await deliver(request, JSON.stringify(completed(payment)))).status()).toBe(200);

  await expect
    .poll(
      async () => {
        const { data: profile } = await db
          .from("profiles")
          .select("expires_at")
          .eq("id", data.user!.id)
          .single();
        return new Date(profile!.expires_at).getTime();
      },
      { timeout: 15_000 },
    )
    .toBe(oneYearAfter(expiresAt).getTime());
  const { data: profile } = await db
    .from("profiles")
    .select("status, joined_at, first_name")
    .eq("id", data.user!.id)
    .single();
  expect(profile).toEqual({
    status: "active",
    joined_at: "2020-05-01T17:00:00+00:00",
    first_name: "Webb",
  });
  expect(await emailsTo(request, email)).toEqual([]);
});

test("an Artist who says no to the Artist Directory when they pay is opted out, until they choose otherwise on My Account", async ({
  page,
  request,
}, testInfo) => {
  const db = admin();
  const email = addressFor(testInfo, "artist-no");
  await clearInbox(request, email);
  const payment = artistPayment(email, "No, leave me out");

  expect((await deliver(request, JSON.stringify(completed(payment)))).status()).toBe(200);

  expect(await profileWithLevel(db, email)).toMatchObject({ level: "artist", status: "active" });
  const html = await welcomeEmail(request, email);
  expect(html).toContain("You asked us to leave you out of our public Artist Directory");
  await signInFrom(page, html);
  const listing = page.getByRole("region", { name: "Your artist listing" });
  await expect(listing.getByText("Opted out", { exact: true })).toBeVisible();
  // The answer itself isn't kept with the payment.
  const { data: kept } = await db
    .from("payments")
    .select("zeffy_details")
    .eq("zeffy_payment_id", payment.id)
    .single();
  expect(kept?.zeffy_details).toMatchObject({ id: payment.id });
  expect(JSON.stringify(kept)).not.toMatch(/question|leave me out/i);

  // They change their mind. Zeffy then sends the payment again, as it does in payment.created, and
  // the reconciliation reads it again for the next nights: what they chose since stands.
  await listing.getByRole("button", { name: "Opt back in" }).click();
  await expect(listing.getByText("Not filled in", { exact: true })).toBeVisible();
  const again = { ...zeffyEvent("payment.created", payment), id: randomUUID() };
  made.events.push(again.id);
  expect((await deliver(request, JSON.stringify(again))).status()).toBe(200);
  await processed(db, [again]);
  await page.reload();
  await expect(listing.getByText("Not filled in", { exact: true })).toBeVisible();

  // Their listing goes in the directory once they've filled it in.
  await listing.getByRole("link", { name: "Fill in your listing" }).click();
  const actName = `Webb and the Answers (${testInfo.project.name})`;
  await page.getByLabel("Act name").fill(actName);
  await page.getByLabel("Website (optional)").fill("www.webbhooker.example");
  await page.getByRole("button", { name: "Save your listing" }).click();
  await expect(page.getByText("Saved. Your listing is in the Artist Directory")).toBeVisible();
  await page.goto("/artists");
  await expect(page.getByRole("heading", { name: actName })).toBeVisible();
});

for (const { answers, answer, recorded } of [
  { answers: "says yes", answer: "Yes, list my act", recorded: [{ opted_out: false }] },
  { answers: "leaves the question blank", answer: undefined, recorded: [] },
]) {
  test(`an Artist who ${answers} when they pay is a member all the same, and isn't opted out`, async ({
    request,
  }, testInfo) => {
    test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
    const db = admin();
    const email = addressFor(testInfo, "artist-yes-or-blank");
    await clearInbox(request, email);
    const event = completed(artistPayment(email, answer));

    expect((await deliver(request, JSON.stringify(event))).status()).toBe(200);

    const { id, level } = await profileWithLevel(db, email);
    expect(level).toBe("artist");
    expect(await welcomeEmail(request, email)).toContain("Our Artist Directory is public");
    await processed(db, [event]);
    const { data } = await db.from("artist_listings").select("opted_out").eq("profile_id", id);
    expect(data).toEqual(recorded);
  });
}

test("a payment under the address a member changed from makes no second account: it goes to the review list for them", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const db = admin();
  const oldEmail = addressFor(testInfo, "former");
  const newEmail = addressFor(testInfo, "former-new");
  await clearInbox(request, oldEmail);

  // A new member joins with a payment under one address, then changes the address they sign in
  // with (here with the admin API, as a technical volunteer would; the record is the same).
  const first = membershipPayment(oldEmail);
  expect((await deliver(request, JSON.stringify(completed(first)))).status()).toBe(200);
  const member = await profileWithLevel(db, oldEmail);
  await welcomeEmail(request, oldEmail);
  const { error } = await db.auth.admin.updateUserById(member.id as string, {
    email: newEmail,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const { data: before } = await db
    .from("profiles")
    .select("email, expires_at")
    .eq("id", member.id)
    .single();
  expect(before?.email).toBe(newEmail);

  // Zeffy sends the first payment again (payment.created carries it too, and the reconciliation
  // reads it again on the next nights), and a renewal arrives under the old address, which
  // Zeffy's recurring payments may keep.
  const again = { ...zeffyEvent("payment.created", first), id: randomUUID() };
  made.events.push(again.id);
  // The renewal comes a second after the first payment, as a renewal is later. Made in the same
  // second, the two would share a paid_at, and the read below, ordered by it, could swap them.
  const renewalPayment = membershipPayment(oldEmail, {
    recurring: null,
    created: first.created + 1,
  });
  const renewal = completed(renewalPayment);
  for (const event of [again, renewal]) {
    expect((await deliver(request, JSON.stringify(event))).status()).toBe(200);
  }
  await processed(db, [again, renewal]);

  // The renewal waits for a person, recorded for the member; the first payment is as it was.
  const { data: recorded } = await db
    .from("payments")
    .select("zeffy_payment_id, profile_id, review_reason, level, period_end")
    .in("zeffy_payment_id", [first.id, renewalPayment.id])
    .order("paid_at", { ascending: true });
  expect(recorded).toEqual([
    {
      zeffy_payment_id: first.id,
      profile_id: member.id,
      review_reason: null,
      level: "individual",
      period_end: expect.any(String),
    },
    {
      zeffy_payment_id: renewalPayment.id,
      profile_id: member.id,
      review_reason: "unmatched",
      level: "individual",
      period_end: null,
    },
  ]);
  // No account for the old address, and the member's membership hasn't changed.
  const { data: oldAccounts } = await db.from("profiles").select("id").eq("email", oldEmail);
  expect(oldAccounts, "no account is made for the address the member changed from").toEqual([]);
  const { data: after } = await db
    .from("profiles")
    .select("email, expires_at")
    .eq("id", member.id)
    .single();
  expect(after).toEqual(before);
  const welcomes = (await emailsTo(request, oldEmail)).filter(
    (message) => message.Subject === "Welcome to the Ozark Blues Society",
  );
  expect(welcomes, "only the first payment's welcome email").toHaveLength(1);
});

test("a payment for a rate missing from the level mapping goes to the review list and changes nothing", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const db = admin();
  const email = addressFor(testInfo, "unmapped");
  const payment = membershipPayment(email, {
    items: [
      { ...recurringMembershipPayment.items[0], rate_id: randomUUID(), rate_title: "Patron" },
    ],
  });

  expect((await deliver(request, JSON.stringify(completed(payment)))).status()).toBe(200);

  await expect
    .poll(
      async () => {
        const { data } = await db
          .from("payments")
          .select("review_reason, profile_id, level, period_end")
          .eq("zeffy_payment_id", payment.id);
        return data;
      },
      { timeout: 15_000 },
    )
    .toEqual([{ review_reason: "unmapped_rate", profile_id: null, level: null, period_end: null }]);
  const { data: profiles } = await db.from("profiles").select("id").eq("email", email);
  expect(profiles, "no account is made for a payment that can't be applied").toEqual([]);
});

test("refuses deliveries that aren't signed with the secret, are stale or were changed", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const db = admin();
  const event = completed(membershipPayment(addressFor(testInfo, "refused")));
  const body = JSON.stringify(event);

  const unsigned = await request.post("/api/zeffy/webhook", {
    headers: { "content-type": "application/json" },
    data: body,
  });
  const forged = await deliver(request, body, { secret: "whsec_not-the-site-secret" });
  const stale = await deliver(request, body, { signedAt: Date.now() / 1000 - 10 * 60 });
  const changed = await deliver(request, body.replace('"amount":3000', '"amount":1'), {
    signedBody: body,
  });
  for (const response of [unsigned, forged, stale, changed]) {
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid signature." });
  }
  const { data } = await db.from("zeffy_events").select("id").eq("id", event.id);
  expect(data, "nothing was stored").toEqual([]);
});
