import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { recurringMembershipPayment, refundedMembershipPayment } from "../lib/zeffy/fixtures";
import { MEMBERSHIP_CAMPAIGN_ID } from "../lib/zeffy/level-mapping";
import { oneYearAfter, parseMembershipPayment } from "../lib/zeffy/membership";
import { deleteMailerLiteRecords } from "./support/mailerlite";
import { emailsTo } from "./support/mailpit";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { PUBLISHABLE_KEY, secretKey, SUPABASE_URL } from "./support/supabase-auth";

// The admin review list of Zeffy membership payments and the level mapping editor (backlog M-5)
// against the local stack and Mailpit, with the synthetic fixture staff. Each test flags payments
// of its own (with fresh Zeffy ids, buyers and rates, through the service role, as the webhook
// would) and maps only its own rates, then deletes what it made. Other tests' flags may be on the
// list too, so each finds its payments by their buyer's name.
const ADMIN = "avery.collins@example.com";
const MANAGER = "jordan.ellis@example.com";
const MEMBER = "marcus.lane@example.com"; // Artist, active, no staff role
const LIST = "/admin/payments";
const ADDRESS_PREFIX = "admin-payments.";

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };

const admin = (): SupabaseClient => createClient(SUPABASE_URL, secretKey(), NO_SESSION);

/**
 * The fixture administrator's own client. Only administrators change the level mapping: the
 * service role reads it and nothing more.
 */
async function asAdministrator(): Promise<SupabaseClient> {
  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, NO_SESSION);
  const { error } = await client.auth.signInWithPassword({
    email: ADMIN,
    password: FIXTURE_PASSWORD,
  });
  if (error) throw new Error(`Signing in ${ADMIN} failed: ${error.message}`);
  return client;
}

// What this worker's tests made, deleted when they're done. Only these: tests in other workers may
// still be using theirs.
const made = {
  payments: [] as string[],
  emails: [] as string[],
  rates: [] as { campaign_id: string; rate_id: string }[],
};

test.afterAll(async () => {
  const db = admin();
  if (made.payments.length > 0) {
    await db.from("payments").delete().in("zeffy_payment_id", made.payments);
  }
  if (made.rates.length > 0) {
    const administrator = await asAdministrator();
    for (const rate of made.rates) {
      const { error } = await administrator.from("zeffy_level_mappings").delete().match(rate);
      if (error) throw new Error(`Removing rate ${rate.rate_id} failed: ${error.message}`);
    }
  }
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

/** "$45.00" for 4500 cents. */
const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** A short id of this test's own, for names and ids that tests running at once never share. */
const runOf = (testInfo: TestInfo) =>
  `${testInfo.project.name}${testInfo.testId.slice(-6)}${randomUUID().slice(0, 4)}`;

type Flag = { zeffyId: string; buyer: string; email: string; rateId: string };

/**
 * Flags a membership payment for review with `reason`, as the webhook does when it can't apply it.
 * The unmapped one is for a rate of its own, named "Artist" like a real one.
 */
async function flagPayment(
  testInfo: TestInfo,
  reason: "unmapped_rate" | "refunded",
  { rateId: sameRate }: { rateId?: string } = {},
): Promise<Flag> {
  const run = runOf(testInfo);
  const zeffyId = randomUUID();
  const email = `${ADDRESS_PREFIX}${run}@example.com`.toLowerCase();
  const fixture = reason === "refunded" ? refundedMembershipPayment : recurringMembershipPayment;
  const rateId =
    reason === "refunded" ? fixture.items[0].rate_id! : (sameRate ?? `e2e-rate-${run}`);
  const created = Math.floor(Date.now() / 1000) - 60;
  const payment = {
    ...fixture,
    id: zeffyId,
    created,
    buyer: { ...fixture.buyer, email, first_name: "Payment", last_name: `Tester ${run}` },
    items: [{ ...fixture.items[0], rate_id: rateId, rate_title: "Artist" }],
    recurring: fixture.recurring && {
      ...fixture.recurring,
      current_period_start: created,
      current_period_end: created + 400 * 24 * 60 * 60,
    },
  };
  const parsed = parseMembershipPayment(payment);
  if (!parsed.ok) throw new Error(`The test payment can't be read: ${parsed.problem}`);
  made.payments.push(zeffyId);
  made.emails.push(email);
  if (reason === "unmapped_rate")
    made.rates.push({ campaign_id: payment.campaign_id, rate_id: rateId });

  const { data, error } = await admin().rpc("flag_zeffy_payment", {
    p_zeffy_payment_id: zeffyId,
    p_reason: reason,
    p_profile_id: null,
    p_level: null,
    p_amount_cents: payment.amount,
    p_currency: payment.currency,
    p_paid_at: new Date(created * 1000).toISOString(),
    p_zeffy_details: parsed.payment,
  });
  expect(error, `flagging the test payment: ${error?.message}`).toBeNull();
  expect((data as { outcome: string }[])[0].outcome).toBe("flagged");
  return { zeffyId, buyer: `Payment Tester ${run}`, email, rateId };
}

async function signIn(page: Page, email: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(LIST)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${LIST}$`));
}

/** The list's card for the payment whose buyer is `buyer`. */
const cardOf = (page: Page, buyer: string) =>
  page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: new RegExp(`^${buyer} — `) }) });

async function paymentRow(zeffyId: string) {
  const { data } = await admin()
    .from("payments")
    .select("review_outcome, reviewed_by, reviewed_at, profile_id, period_end, level")
    .eq("zeffy_payment_id", zeffyId)
    .single();
  return data as Record<string, string | null>;
}

/**
 * The recorded changes to the rate's mapping, oldest first. Administrators read the record; the
 * service role can't.
 */
async function mappingChanges(rateId: string) {
  const administrator = await asAdministrator();
  const { data, error } = await administrator
    .from("zeffy_level_mapping_changes")
    .select("change, old_level, new_level, changed_by")
    .eq("rate_id", rateId)
    .order("id", { ascending: true });
  if (error) throw new Error(`Reading the mapping's changes failed: ${error.message}`);
  return data;
}

async function profileId(email: string) {
  const { data } = await admin().from("profiles").select("id").eq("email", email).single();
  return (data as { id: string }).id;
}

/** Whether a welcome email has reached `address` in Mailpit. */
async function welcomed(request: APIRequestContext, address: string) {
  await expect
    .poll(
      async () =>
        (await emailsTo(request, address)).some(
          (message) => message.Subject === "Welcome to the Ozark Blues Society",
        ),
      { message: `the welcome email to ${address}`, timeout: 15_000 },
    )
    .toBe(true);
}

test("a visitor is sent to sign in first", async ({ page }) => {
  await page.goto(LIST);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin%2Fpayments$/);
});

test("a member without a staff role can't open the list", async ({ page }) => {
  await signIn(page, MEMBER);
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "Only administrators and membership managers can review payments.",
  );
  await expect(main.getByRole("heading", { name: /Waiting for review/ })).toHaveCount(0);
});

test("an administrator maps an unmapped rate from its payment, which then applies", async ({
  page,
  request,
}, testInfo) => {
  const flag = await flagPayment(testInfo, "unmapped_rate");
  // A second payment for the same new rate.
  const second = await flagPayment(testInfo, "unmapped_rate", { rateId: flag.rateId });
  await signIn(page, ADMIN);

  const card = cardOf(page, flag.buyer);
  await expect(card).toContainText("Rate not in the level mapping");
  await expect(card).toContainText("Its rate (“Artist”) isn't in the level mapping");
  await expect(card).toContainText(flag.email);
  // The rate is named after a level, so that level is suggested.
  const level = card.getByLabel("Level for the “Artist” rate");
  await expect(level).toHaveValue("artist");
  await level.selectOption("individual");
  await card.getByRole("button", { name: "Add the rate and apply the payment" }).click();

  const status = page.getByRole("status").filter({ hasText: "Added" });
  await expect(status).toContainText(
    "Added the “Artist” rate to the level mapping as Individual. Applied Payment Tester",
  );
  await expect(status).toContainText(
    "The website made an account for their email address and emailed them a welcome with a sign-in link.",
  );
  await expect(cardOf(page, flag.buyer)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Waiting for review/ })).toBeFocused();

  const row = await paymentRow(flag.zeffyId);
  expect(row.review_outcome).toBe("reprocessed");
  expect(row.reviewed_by).toBe(await profileId(ADMIN));
  expect(row.level).toBe("individual");
  expect(row.period_end).not.toBeNull();
  const { data: member } = await admin()
    .from("profiles")
    .select("level, status")
    .eq("email", flag.email)
    .single();
  expect(member).toEqual({ level: "individual", status: "active" });
  await welcomed(request, flag.email);
  // The new rate is in the mapping now, and the change is recorded in the administrator's name.
  await expect(page.getByRole("list", { name: "Mapped rates" })).toContainText(
    `Rate ${flag.rateId}`,
  );
  expect(await mappingChanges(flag.rateId)).toEqual([
    {
      change: "added",
      old_level: null,
      new_level: "individual",
      changed_by: await profileId(ADMIN),
    },
  ]);

  // The other payment for the rate can be processed now.
  const secondCard = cardOf(page, second.buyer);
  await expect(secondCard).toContainText(
    "The “Artist” rate is in the level mapping now, as Individual. Select Process again to apply the payment.",
  );
  await expect(secondCard.getByLabel(/Level for/)).toHaveCount(0);
  await secondCard.getByRole("button", { name: "Process again" }).click();
  await expect(page.getByRole("status").filter({ hasText: second.buyer })).toContainText(
    `Applied ${second.buyer}'s payment.`,
  );
  await expect(cardOf(page, second.buyer)).toHaveCount(0);
  expect((await paymentRow(second.zeffyId)).review_outcome).toBe("reprocessed");
  await welcomed(request, second.email);
});

/**
 * A member who has changed the address they sign in with, and their renewal under the old address,
 * flagged for them as the webhook does (op-0vy.58).
 */
async function flagFormerAddressPayment(testInfo: TestInfo) {
  const db = admin();
  const run = runOf(testInfo);
  const buyer = `Former Member ${run}`;
  const oldEmail = `${ADDRESS_PREFIX}former.${run}@example.com`.toLowerCase();
  // Long, with no hyphen after the prefix: the answer names it, and it must wrap on a phone.
  const newEmail = `${ADDRESS_PREFIX}formermembersnewaddress.${run}@example.com`.toLowerCase();
  made.emails.push(oldEmail, newEmail);
  // A member who has changed the address they sign in with.
  const { data: account, error } = await db.auth.admin.createUser({
    email: oldEmail,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const memberId = account.user!.id;
  const expiresAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
  expiresAt.setUTCMilliseconds(0);
  await db
    .from("profiles")
    .update({
      first_name: "Former",
      last_name: `Member ${run}`,
      level: "artist",
      status: "expiring",
      expires_at: expiresAt.toISOString(),
      joined_at: "2021-06-01T17:00:00Z",
    })
    .eq("id", memberId);
  const moved = await db.auth.admin.updateUserById(memberId, {
    email: newEmail,
    email_confirm: true,
  });
  expect(moved.error).toBeNull();
  // Their renewal arrives under the old address, and is flagged for them as the webhook does.
  const zeffyId = randomUUID();
  made.payments.push(zeffyId);
  const created = Math.floor(Date.now() / 1000) - 60;
  const parsed = parseMembershipPayment({
    ...recurringMembershipPayment,
    id: zeffyId,
    created,
    buyer: {
      ...recurringMembershipPayment.buyer,
      email: oldEmail,
      first_name: "Former",
      last_name: `Member ${run}`,
    },
    recurring: null,
  });
  if (!parsed.ok) throw new Error(`The test payment can't be read: ${parsed.problem}`);
  const flagged = await db.rpc("flag_zeffy_payment", {
    p_zeffy_payment_id: zeffyId,
    p_reason: "unmatched",
    p_profile_id: memberId,
    p_level: "individual",
    p_amount_cents: parsed.payment.amount,
    p_currency: parsed.payment.currency,
    p_paid_at: new Date(created * 1000).toISOString(),
    p_zeffy_details: parsed.payment,
  });
  expect(flagged.error, `flagging the test payment: ${flagged.error?.message}`).toBeNull();
  return { buyer, oldEmail, newEmail, memberId, expiresAt, zeffyId };
}

test("an administrator applies a payment under a member's former address to that member", async ({
  page,
  request,
}, testInfo) => {
  const db = admin();
  const { buyer, oldEmail, newEmail, memberId, expiresAt, zeffyId } =
    await flagFormerAddressPayment(testInfo);
  await signIn(page, ADMIN);

  const card = cardOf(page, buyer);
  await expect(card).toContainText("No single member to match");
  await expect(card).toContainText(
    "The buyer paid with an email address the member below used to sign in with, before they changed it",
  );
  await expect(card).toContainText(oldEmail);
  await expect(card).toContainText(`${buyer} (${newEmail})`);
  await expect(card.getByRole("button", { name: "Process again" })).toHaveCount(0);
  await card.getByRole("button", { name: "Apply to this member" }).click();

  // The answer names the member it went to, with the address they sign in with, which wraps on a
  // phone instead of widening the page.
  await expect(page.getByRole("status").filter({ hasText: buyer })).toContainText(
    `Applied ${buyer}'s payment to the membership of ${buyer} (${newEmail}). The membership runs until`,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
  await expect(cardOf(page, buyer)).toHaveCount(0);
  const row = await paymentRow(zeffyId);
  expect(row).toMatchObject({
    review_outcome: "reprocessed",
    reviewed_by: await profileId(ADMIN),
    profile_id: memberId,
    level: "individual",
  });
  expect(row.period_end).not.toBeNull();
  // The member's own membership has the year, and no account was made for the old address.
  const { data: member } = await db
    .from("profiles")
    .select("email, level, status, expires_at")
    .eq("id", memberId)
    .single();
  expect(member).toMatchObject({ email: newEmail, level: "individual", status: "active" });
  expect(new Date(member!.expires_at).getTime()).toBe(oneYearAfter(expiresAt).getTime());
  const { data: oldAccounts } = await db.from("profiles").select("id").eq("email", oldEmail);
  expect(oldAccounts).toEqual([]);
  const welcomes = [
    ...(await emailsTo(request, oldEmail)),
    ...(await emailsTo(request, newEmail)),
  ].filter((message) => message.Subject === "Welcome to the Ozark Blues Society");
  expect(welcomes, "a member renewing gets no welcome email").toEqual([]);
});

test("Apply to this member credits nobody once another member signs in with the old address", async ({
  page,
  request,
}, testInfo) => {
  const db = admin();
  const { buyer, oldEmail, newEmail, memberId, expiresAt, zeffyId } =
    await flagFormerAddressPayment(testInfo);
  // Since the flag, another member has started to sign in with the old address (a family's shared
  // address, say): the payment may be theirs now.
  const { data: other, error } = await db.auth.admin.createUser({
    email: oldEmail,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const otherId = other.user!.id;
  await db.from("profiles").update({ first_name: "Other", last_name: "Holder" }).eq("id", otherId);
  const profilesOf = async () => {
    const { data } = await db
      .from("profiles")
      .select("id, email, level, status, expires_at, joined_at")
      .in("id", [memberId, otherId])
      .order("id");
    return data;
  };
  const before = await profilesOf();
  expect(before).toHaveLength(2);
  await signIn(page, ADMIN);

  // The card comes from the stored flag, so it still offers the member it names.
  const card = cardOf(page, buyer);
  await expect(card).toContainText(`${buyer} (${newEmail})`);
  await card.getByRole("button", { name: "Apply to this member" }).click();

  await expect(page.getByRole("alert").filter({ hasText: buyer })).toHaveText(
    `${buyer}'s payment wasn't applied: another member signs in with the email address it was paid with now, so it may be theirs. It stays on the list. Ask the website's technical contact.`,
  );
  // Still on the list as it was, naming the member, open, applied to nobody.
  await expect(cardOf(page, buyer)).toContainText(`${buyer} (${newEmail})`);
  await expect(
    cardOf(page, buyer).getByRole("button", { name: "Apply to this member" }),
  ).toBeVisible();
  expect(await paymentRow(zeffyId)).toMatchObject({
    review_outcome: null,
    reviewed_by: null,
    reviewed_at: null,
    profile_id: memberId,
    period_end: null,
  });
  // Neither membership changed, and nobody was emailed.
  expect(await profilesOf()).toEqual(before);
  const member = before?.find(({ id }) => id === memberId);
  expect(new Date(member?.expires_at).getTime()).toBe(expiresAt.getTime());
  const emails = [...(await emailsTo(request, oldEmail)), ...(await emailsTo(request, newEmail))];
  expect(
    emails.filter((message) => message.Subject === "Welcome to the Ozark Blues Society"),
  ).toEqual([]);
});

test("a membership manager resolves a refund but can't map a rate", async ({ page }, testInfo) => {
  const refund = await flagPayment(testInfo, "refunded");
  const unmapped = await flagPayment(testInfo, "unmapped_rate");
  await signIn(page, MANAGER);

  // An unmapped rate: the manager can only process it again, which can't work yet.
  const unmappedCard = cardOf(page, unmapped.buyer);
  await expect(unmappedCard).toContainText(
    "An administrator adds the “Artist” rate to the level mapping first.",
  );
  await expect(unmappedCard.getByRole("button", { name: /Add the rate/ })).toHaveCount(0);
  await unmappedCard.getByRole("button", { name: "Process again" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "still can't" })).toHaveText(
    "It still can't be applied: its rate isn't in the level mapping. An administrator adds it first.",
  );
  await expect(cardOf(page, unmapped.buyer)).toHaveCount(1);

  const refundCard = cardOf(page, refund.buyer);
  await expect(refundCard).toContainText("Refunded in full");
  await expect(refundCard).toContainText("It never changed a membership.");
  await expect(refundCard.getByRole("link", { name: "The receipt in Zeffy" })).toHaveAttribute(
    "href",
    /^https:\/\//,
  );
  await refundCard.getByRole("button", { name: "Mark resolved" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Marked resolved" })).toHaveText(
    `Marked resolved: the ${dollars(refundedMembershipPayment.amount)} payment is off the list.`,
  );
  await expect(cardOf(page, refund.buyer)).toHaveCount(0);

  const row = await paymentRow(refund.zeffyId);
  expect(row.review_outcome).toBe("resolved");
  expect(row.reviewed_by).toBe(await profileId(MANAGER));

  // The level mapping is for administrators.
  await expect(page.getByRole("main")).toContainText("Administrators keep the level mapping");
  await expect(page.getByRole("heading", { name: "Add a rate" })).toHaveCount(0);
});

test("an administrator adds a rate to the mapping, changes its level and removes it", async ({
  page,
}, testInfo) => {
  const rateId = `e2e-rate-${runOf(testInfo)}`;
  made.rates.push({ campaign_id: MEMBERSHIP_CAMPAIGN_ID, rate_id: rateId });
  await signIn(page, ADMIN);

  const form = page
    .locator("form")
    .filter({ has: page.getByRole("heading", { name: "Add a rate" }) });
  await form.getByRole("button", { name: "Add rate" }).click();
  await expect(form.getByLabel("Campaign id")).toHaveAccessibleDescription(/Enter the campaign id/);

  await form.getByLabel("Campaign id").fill(MEMBERSHIP_CAMPAIGN_ID);
  await form.getByLabel("Rate id").fill(rateId);
  await form.getByLabel("Level").selectOption("individual");
  await form.getByRole("button", { name: "Add rate" }).click();
  await expect(form.getByRole("status")).toHaveText(`Added rate ${rateId} as Individual.`);

  const row = page
    .getByRole("list", { name: "Mapped rates" })
    .getByRole("listitem")
    .filter({ hasText: `Rate ${rateId}` });
  await expect(row.getByLabel("Level")).toHaveValue("individual");
  await row.getByLabel("Level").selectOption("sponsor");
  await row.getByRole("button", { name: "Save level" }).click();
  await expect(page.getByRole("status").filter({ hasText: "now buys" })).toHaveText(
    `Rate ${rateId} now buys Sponsor memberships. Payments applied before keep their level.`,
  );
  const { data } = await admin()
    .from("zeffy_level_mappings")
    .select("level")
    .eq("rate_id", rateId)
    .single();
  expect(data).toEqual({ level: "sponsor" });

  await row.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Removed" })).toHaveText(
    `Removed rate ${rateId} from the level mapping. Its next payments go to the review list.`,
  );
  await expect(row).toHaveCount(0);

  // Each change is recorded, in the administrator's name, with the level before and after.
  const by = await profileId(ADMIN);
  expect(await mappingChanges(rateId)).toEqual([
    { change: "added", old_level: null, new_level: "individual", changed_by: by },
    { change: "changed", old_level: "individual", new_level: "sponsor", changed_by: by },
    { change: "removed", old_level: "sponsor", new_level: null, changed_by: by },
  ]);
});
