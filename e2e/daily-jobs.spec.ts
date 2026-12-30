import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type TestInfo } from "@playwright/test";
import { createMailpitSender, type SendEmail } from "../lib/email/send";
import { runDailyJobs } from "../lib/jobs/daily";
import { createFormerMemberStore } from "../lib/jobs/former-member-store";
import type { GigSenderStore } from "../lib/jobs/former-members";
import { createListingStore } from "../lib/jobs/listing-store";
import { createMembershipStore } from "../lib/jobs/membership-store";
import { createMailerLiteClient } from "../lib/mailerlite/client";
import { FAKE_API_KEY, fakeMailerLite } from "../lib/mailerlite/fake-api";
import { createMailerLiteStore } from "../lib/mailerlite/store";
import { MEMBER_GROUPS, syncMailerLite } from "../lib/mailerlite/sync";
import { recurringMembershipPayment } from "../lib/zeffy/fixtures";
import { ZEFFY_MANAGE_PAYMENT_URL } from "../lib/zeffy/manage-payment";
import { parseMembershipPayment } from "../lib/zeffy/membership";
import { createPaymentStore } from "../lib/zeffy/payment-store";
import { recordMembershipPayment } from "../lib/zeffy/payments";
import { createGigSenderStore } from "../sanity/content/gig-senders";
import { VENUES } from "./fixtures/sanity-events.mts";
import { addListings } from "./support/listings";
import { clearInbox, emailsTo, MAILPIT_URL } from "./support/mailpit";
import {
  deleteFromStandIn,
  queryStandIn,
  SANITY_STAND_IN_URL,
  WRITE_TOKEN,
  writeToStandIn,
} from "./support/sanity";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// The daily jobs (backlog E-2, K-4's classifieds step, and the deletion of former members' records)
// against the local database and Mailpit. They don't use a page, so they run once, in the desktop
// project.
//
// The jobs run here in the test, not through the route: the route always works from the real
// clock and across every member, and the local database is shared. Here the clock is fake, from
// 2000 to 2003, when only the members and listings these tests create have memberships ending (or
// ended 5 years before) or listings coming down, so it emails nobody else, deletes nobody else and
// takes no one else's listing down.
// Each test has its own date and its own addresses, so none touches another's members. They still
// run in order: whatever its clock, a run deletes the photos of every deleted listing. The status
// update is left out because it would move every member in the database to "active"
// (supabase/tests/membership_emails_test.sql covers it). So is Sanity: each run is told what Site
// settings' "Zeffy sends renewal reminders" says, and only the former members test takes names off
// gigs, in the end-to-end tests' stand-in for Sanity.
test.describe.configure({ mode: "default" });

const inDesktop = (testInfo: TestInfo) => testInfo.project.name === "desktop";
const DESKTOP_ONLY = "No page: runs once, in the desktop project";

const NOW = new Date("2001-06-15T13:00:00Z");
const ADDRESS_PREFIX = "daily-jobs.";
/** For the members who post listings, which they do signed in. */
const PASSWORD = "daily-jobs-e2e-only";

/**
 * Deletes a test's members (their addresses start with `prefix`), with their listings and claims,
 * including any an earlier run left behind.
 */
async function deleteTestMembers(admin: SupabaseClient, prefix = ADDRESS_PREFIX) {
  const { data, error } = await admin
    .from("profiles")
    .select("id")
    .like("email", `${prefix}%@example.com`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

type TestMember = {
  name: string;
  expiresAt: string;
  autoRenew: boolean;
  /** The subject of the one email the member should get, or null for none. */
  subject: string | null;
};

const MEMBERS: TestMember[] = [
  {
    name: "reminder",
    expiresAt: "2001-07-15T23:00:00Z",
    autoRenew: false,
    subject: "Time to renew your Ozark Blues Society membership",
  },
  {
    name: "last-reminder",
    expiresAt: "2001-06-22T17:00:00Z",
    autoRenew: false,
    subject: "Last reminder: your membership ends on June 22, 2001",
  },
  {
    name: "lapsed",
    expiresAt: "2001-06-01T17:00:00Z",
    autoRenew: false,
    subject: "Your Ozark Blues Society membership has ended",
  },
  // On auto-renew: a notice that the membership renews by itself, not a reminder to pay.
  {
    name: "auto-renew",
    expiresAt: "2001-07-15T23:00:00Z",
    autoRenew: true,
    subject: "Your Ozark Blues Society membership renews on July 15, 2001",
  },
  {
    name: "send-fails",
    expiresAt: "2001-07-10T23:00:00Z",
    autoRenew: false,
    subject: "Time to renew your Ozark Blues Society membership",
  },
  {
    name: "auto-renew-last",
    expiresAt: "2001-06-22T17:00:00Z",
    autoRenew: true,
    subject: "Reminder: your membership renews on June 22, 2001",
  },
  // On auto-renew too, but it ended: Zeffy couldn't take the renewal payment.
  {
    name: "auto-renew-lapsed",
    expiresAt: "2001-06-01T17:00:00Z",
    autoRenew: true,
    subject: "Your Ozark Blues Society membership didn't renew",
  },
];

test("sends each membership email due once, and retries one that failed", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await deleteTestMembers(admin);
  try {
    await sendsEachEmailOnce(request, admin);
  } finally {
    await deleteTestMembers(admin);
  }
});

async function sendsEachEmailOnce(request: APIRequestContext, admin: SupabaseClient) {
  const run = randomBytes(4).toString("hex");
  const addressOf = (member: TestMember) => `${ADDRESS_PREFIX}${run}.${member.name}@example.com`;
  const ids = new Map<string, string>();
  for (const member of MEMBERS) {
    await clearInbox(request, addressOf(member));
    const { data, error } = await admin.auth.admin.createUser({
      email: addressOf(member),
      email_confirm: true,
      user_metadata: { first_name: "Sam" },
    });
    expect(error).toBeNull();
    const id = data.user!.id;
    ids.set(member.name, id);
    // As the Zeffy webhook will: the sign-up trigger has made the profile.
    const { error: updateError } = await admin
      .from("profiles")
      .update({ level: "artist", expires_at: member.expiresAt, auto_renew: member.autoRenew })
      .eq("id", id);
    expect(updateError).toBeNull();
  }

  const mailpit = createMailpitSender({ url: MAILPIT_URL, from: "onboarding@resend.dev" });
  const failing = addressOf(MEMBERS[4]);
  const sendFailingOnce: SendEmail = async (email) => {
    if (email.to === failing) throw new Error("Resend refused the email (HTTP 500)");
    return mailpit(email);
  };
  const runJobs = (send: SendEmail) => runJobsAt(admin, send, NOW);

  const first = await runJobs(sendFailingOnce);

  expect(first.errors).toEqual([
    `Sending renewal_reminder for profile ${ids.get("send-fails")}: Resend refused the email (HTTP 500)`,
  ]);
  for (const member of MEMBERS) {
    const expected = member.name === "send-fails" ? [] : member.subject ? [member.subject] : [];
    const subjects = (await emailsTo(request, addressOf(member))).map((email) => email.Subject);
    expect(subjects, `emails to the ${member.name} member`).toEqual(expected);
  }

  // Each email sent has a claim recording Mailpit's id for it; the failed one has none.
  const claims = async () => {
    const { data, error } = await admin
      .from("membership_emails")
      .select("profile_id, kind, expires_at, sent_at, provider_id")
      .in("profile_id", [...ids.values()]);
    expect(error).toBeNull();
    return data!;
  };
  const afterFirst = await claims();
  // What a member on auto-renew gets is claimed under the same kind as everyone else's.
  expect(afterFirst.map((claim) => claim.kind).sort()).toEqual([
    "membership_lapsed",
    "membership_lapsed",
    "renewal_last_reminder",
    "renewal_last_reminder",
    "renewal_reminder",
    "renewal_reminder",
  ]);
  for (const claim of afterFirst) {
    const member = MEMBERS.find((m) => ids.get(m.name) === claim.profile_id)!;
    const [email] = await emailsTo(request, addressOf(member));
    expect(claim.provider_id).toBe(email.ID);
    expect(claim.sent_at).not.toBeNull();
    expect(new Date(claim.expires_at).toISOString()).toBe(new Date(member.expiresAt).toISOString());
  }

  // The notices link to Zeffy, where members manage their card and auto-renew, never to the Join
  // page; the reminders and the lapsed note link to the Join page. The lapsed note for a member on
  // auto-renew has both: Zeffy to update their card, the Join page if Zeffy has given up.
  const links = {
    "auto-renew": { toJoin: false, toZeffy: true },
    "auto-renew-last": { toJoin: false, toZeffy: true },
    reminder: { toJoin: true, toZeffy: false },
    lapsed: { toJoin: true, toZeffy: false },
    "auto-renew-lapsed": { toJoin: true, toZeffy: true },
  };
  for (const [name, expected] of Object.entries(links)) {
    const member = MEMBERS.find((m) => m.name === name)!;
    const [email] = await emailsTo(request, addressOf(member));
    const message = (await (
      await request.get(`${MAILPIT_URL}/api/v1/message/${email.ID}`)
    ).json()) as { HTML: string };
    const toJoin = message.HTML.includes('href="http://localhost:3000/join"');
    const toZeffy = message.HTML.includes(`href="${ZEFFY_MANAGE_PAYMENT_URL}"`);
    expect({ toJoin, toZeffy }, `links in the email to the ${name} member`).toEqual(expected);
  }

  // The same day again: only the email that failed goes out.
  const second = await runJobs(mailpit);

  expect(second.errors).toEqual([]);
  for (const member of MEMBERS) {
    const subjects = (await emailsTo(request, addressOf(member))).map((email) => email.Subject);
    expect(subjects, `emails to the ${member.name} member`).toEqual(
      member.subject ? [member.subject] : [],
    );
  }
  expect(await claims()).toHaveLength(MEMBERS.length);

  for (const member of MEMBERS) await clearInbox(request, addressOf(member));
}

/**
 * Runs the daily jobs at `now`, without the status update (see the top of this file), as if Site
 * settings' "Zeffy sends renewal reminders" said `zeffySendsRenewalReminders`. Deleted members'
 * names on gigs wait, as while the website can't write to Sanity, unless `gigSenders` is given.
 */
function runJobsAt(
  admin: SupabaseClient,
  send: SendEmail,
  now: Date,
  zeffySendsRenewalReminders = false,
  gigSenders?: GigSenderStore,
) {
  const jobs = { ...createMembershipStore(admin), refreshStatuses: async () => ({}) };
  return runDailyJobs({
    now,
    store: jobs,
    formerMembers: createFormerMemberStore(admin),
    gigSenders,
    listings: createListingStore(admin),
    send,
    siteUrl: "http://localhost:3000",
    zeffySendsRenewalReminders: async () => zeffySendsRenewalReminders,
  });
}

/** The setting test's clock and addresses, apart from the other tests'. */
const ZEFFY_NOW = new Date("2003-06-15T13:00:00Z");
const ZEFFY_PREFIX = "daily-jobs-zeffy.";

test("sends no renewal reminders while Zeffy sends them, and catches up when it stops", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await deleteTestMembers(admin, ZEFFY_PREFIX);
  try {
    await sendsNoRemindersWhileZeffyDoes(request, admin);
  } finally {
    await deleteTestMembers(admin, ZEFFY_PREFIX);
  }
});

async function sendsNoRemindersWhileZeffyDoes(request: APIRequestContext, admin: SupabaseClient) {
  const run = randomBytes(4).toString("hex");
  const members = [
    { name: "reminder", expiresAt: "2003-07-15T23:00:00Z", autoRenew: false },
    { name: "auto-renew-last", expiresAt: "2003-06-22T17:00:00Z", autoRenew: true },
    { name: "lapsed", expiresAt: "2003-06-01T17:00:00Z", autoRenew: false },
  ];
  const addressOf = (name: string) => `${ZEFFY_PREFIX}${run}.${name}@example.com`;
  for (const member of members) {
    await clearInbox(request, addressOf(member.name));
    const { data, error } = await admin.auth.admin.createUser({
      email: addressOf(member.name),
      email_confirm: true,
      user_metadata: { first_name: "Sam" },
    });
    expect(error).toBeNull();
    const { error: updateError } = await admin
      .from("profiles")
      .update({ level: "artist", expires_at: member.expiresAt, auto_renew: member.autoRenew })
      .eq("id", data.user!.id);
    expect(updateError).toBeNull();
  }
  const subjects = async (name: string) =>
    (await emailsTo(request, addressOf(name))).map((email) => email.Subject);
  const mailpit = createMailpitSender({ url: MAILPIT_URL, from: "onboarding@resend.dev" });

  // Site settings' "Zeffy sends renewal reminders" is on: only the lapsed note goes out.
  const whileZeffySends = await runJobsAt(admin, mailpit, ZEFFY_NOW, true);

  expect(whileZeffySends.errors).toEqual([]);
  expect(whileZeffySends.emails.zeffySendsRenewalReminders).toBe(true);
  expect(whileZeffySends.emails.sent).toEqual({
    renewal_reminder: 0,
    renewal_last_reminder: 0,
    membership_lapsed: 1,
  });
  expect(await subjects("reminder")).toEqual([]);
  expect(await subjects("auto-renew-last")).toEqual([]);
  expect(await subjects("lapsed")).toEqual(["Your Ozark Blues Society membership has ended"]);

  // Turned off again: the reminders still within their days go out, and nothing goes twice.
  const afterwards = await runJobsAt(admin, mailpit, ZEFFY_NOW, false);

  expect(afterwards.errors).toEqual([]);
  expect(afterwards.emails.zeffySendsRenewalReminders).toBe(false);
  expect(await subjects("reminder")).toEqual(["Time to renew your Ozark Blues Society membership"]);
  expect(await subjects("auto-renew-last")).toEqual([
    "Reminder: your membership renews on June 22, 2003",
  ]);
  expect(await subjects("lapsed")).toEqual(["Your Ozark Blues Society membership has ended"]);

  for (const member of members) await clearInbox(request, addressOf(member.name));
}

/**
 * The review list tests' clocks and addresses, apart from the other tests'. In March and October: a
 * membership these tests renew ends a year later, on a day no other test's run emails anyone about.
 */
const REVIEW_NOW = new Date("2000-03-15T13:00:00Z");
const REVIEW_PREFIX = "daily-jobs-review.";
const EARLY_NOW = new Date("2000-10-15T13:00:00Z");
const EARLY_PREFIX = "daily-jobs-early.";

/** The rate the fixture payment buys, which the level mapping has (at individual). */
const MAPPED_RATE = recurringMembershipPayment.items[0].rate_id;

/** Members who renew, so no welcome email is due. */
const paymentDeps = (admin: SupabaseClient) => ({
  store: createPaymentStore(admin),
  sendWelcome: () => Promise.reject(new Error("A member who renews gets no welcome email")),
});

/**
 * A member who has paid for another year, while their payment waits on the review list. They had
 * changed the address they sign in with, and Zeffy took the payment, at `rateId`, under the old
 * one. So the webhook's rules leave it on the list, for `reason`, naming them. Their addresses and
 * the payment's id start with `name`.
 */
async function memberWhoPaid(
  admin: SupabaseClient,
  name: string,
  paid: {
    expiresAt: string;
    paidAt: string;
    autoRenew: boolean;
    rateId: string | null;
    reason: string;
  },
) {
  const address = `${name}@example.com`;
  const oldAddress = `${name}.old@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email: oldAddress,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const id = data.user!.id;
  const moved = await admin.auth.admin.updateUserById(id, { email: address });
  expect(moved.error).toBeNull();
  const { error: updateError } = await admin
    .from("profiles")
    .update({
      level: "individual",
      joined_at: "1999-03-01T18:00:00Z",
      expires_at: paid.expiresAt,
      auto_renew: paid.autoRenew,
    })
    .eq("id", id);
  expect(updateError).toBeNull();
  const parsed = parseMembershipPayment({
    ...recurringMembershipPayment,
    id: name,
    created: Date.parse(paid.paidAt) / 1000,
    buyer: { ...recurringMembershipPayment.buyer, email: oldAddress },
    items: [{ ...recurringMembershipPayment.items[0], rate_id: paid.rateId }],
    recurring: null,
  });
  if (!parsed.ok) throw new Error(`The test payment can't be read: ${parsed.problem}`);
  const { payment } = parsed;
  expect(await recordMembershipPayment(payment, paymentDeps(admin))).toEqual({
    outcome: "flagged",
    reason: paid.reason,
    profileId: id,
  });
  return { id, address, payment };
}

type PaidMember = Awaited<ReturnType<typeof memberWhoPaid>>;

/** Staff apply the first member's payment to them, and dismiss the second's. */
async function applyAndDismiss(admin: SupabaseClient, applied: PaidMember, dismissed: PaidMember) {
  expect(
    await recordMembershipPayment(applied.payment, paymentDeps(admin), {
      formerAddressOf: applied.id,
    }),
  ).toMatchObject({ outcome: "applied", profileId: applied.id });
  const { error } = await admin
    .from("payments")
    .update({ reviewed_at: new Date().toISOString(), review_outcome: "dismissed" })
    .eq("zeffy_payment_id", dismissed.payment.id);
  expect(error).toBeNull();
}

/** Deletes a review list test's payments, then its members: payments stay when a member goes. */
async function deletePaidMembers(admin: SupabaseClient, prefix: string) {
  const { error } = await admin.from("payments").delete().like("zeffy_payment_id", `${prefix}%`);
  expect(error).toBeNull();
  await deleteTestMembers(admin, prefix);
}

const nextMorning = (now: Date) => new Date(now.getTime() + 24 * 60 * 60 * 1000);

test("sends no lapsed note while the member's payment waits on the review list", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await deletePaidMembers(admin, REVIEW_PREFIX);
  try {
    await holdsTheNoteWhileAPaymentWaits(request, admin);
  } finally {
    await deletePaidMembers(admin, REVIEW_PREFIX);
  }
});

async function holdsTheNoteWhileAPaymentWaits(request: APIRequestContext, admin: SupabaseClient) {
  const run = randomBytes(4).toString("hex");
  // Both memberships ended 14 days ago, and Zeffy took the payments five minutes later.
  const ended = { expiresAt: "2000-03-01T18:00:00Z", paidAt: "2000-03-01T18:05:00Z" };
  const applied = await memberWhoPaid(admin, `${REVIEW_PREFIX}${run}.applied`, {
    ...ended,
    autoRenew: true,
    rateId: MAPPED_RATE,
    reason: "unmatched",
  });
  const dismissed = await memberWhoPaid(admin, `${REVIEW_PREFIX}${run}.dismissed`, {
    ...ended,
    autoRenew: false,
    rateId: "daily-jobs-review-rate",
    reason: "unmapped_rate",
  });
  const subjects = async ({ address }: PaidMember) =>
    (await emailsTo(request, address)).map((email) => email.Subject);
  const mailpit = createMailpitSender({ url: MAILPIT_URL, from: "onboarding@resend.dev" });

  const whileTheyWait = await runJobsAt(admin, mailpit, REVIEW_NOW);

  expect(whileTheyWait.errors).toEqual([]);
  expect(whileTheyWait.emails.sent.membership_lapsed).toBe(0);
  expect(await subjects(applied)).toEqual([]);
  expect(await subjects(dismissed)).toEqual([]);

  await applyAndDismiss(admin, applied, dismissed);

  // The next morning the second member gets the note, and only once.
  for (const sent of [1, 0]) {
    const summary = await runJobsAt(admin, mailpit, nextMorning(REVIEW_NOW));
    expect(summary.errors).toEqual([]);
    expect(summary.emails.sent.membership_lapsed).toBe(sent);
    expect(await subjects(applied)).toEqual([]);
    expect(await subjects(dismissed)).toEqual(["Your Ozark Blues Society membership has ended"]);
  }

  for (const { address } of [applied, dismissed]) await clearInbox(request, address);
}

test("sends no reminder to renew while the member's payment waits on the review list", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await deletePaidMembers(admin, EARLY_PREFIX);
  try {
    await holdsTheRemindersWhileAPaymentWaits(request, admin);
  } finally {
    await deletePaidMembers(admin, EARLY_PREFIX);
  }
});

async function holdsTheRemindersWhileAPaymentWaits(
  request: APIRequestContext,
  admin: SupabaseClient,
) {
  const run = randomBytes(4).toString("hex");
  // They paid five days ago. The first and the last membership end in 30 days, the second in 7.
  const paidAt = "2000-10-10T17:00:00Z";
  const applied = await memberWhoPaid(admin, `${EARLY_PREFIX}${run}.applied`, {
    expiresAt: "2000-11-14T18:00:00Z",
    paidAt,
    autoRenew: false,
    rateId: MAPPED_RATE,
    reason: "unmatched",
  });
  const dismissed = await memberWhoPaid(admin, `${EARLY_PREFIX}${run}.dismissed`, {
    expiresAt: "2000-10-22T17:00:00Z",
    paidAt,
    autoRenew: false,
    rateId: "daily-jobs-early-rate",
    reason: "unmapped_rate",
  });
  const onAutoRenew = await memberWhoPaid(admin, `${EARLY_PREFIX}${run}.auto-renew`, {
    expiresAt: "2000-11-14T18:00:00Z",
    paidAt,
    autoRenew: true,
    rateId: MAPPED_RATE,
    reason: "unmatched",
  });
  const subjects = async ({ address }: PaidMember) =>
    (await emailsTo(request, address)).map((email) => email.Subject);
  const mailpit = createMailpitSender({ url: MAILPIT_URL, from: "onboarding@resend.dev" });
  const notice = ["Your Ozark Blues Society membership renews on November 14, 2000"];

  const whileTheyWait = await runJobsAt(admin, mailpit, EARLY_NOW);

  // Only the notice goes out: it says the membership renews by itself, and asks for nothing.
  expect(whileTheyWait.errors).toEqual([]);
  expect(whileTheyWait.emails.sent).toEqual({
    renewal_reminder: 1,
    renewal_last_reminder: 0,
    membership_lapsed: 0,
  });
  expect(await subjects(applied)).toEqual([]);
  expect(await subjects(dismissed)).toEqual([]);
  expect(await subjects(onAutoRenew)).toEqual(notice);

  await applyAndDismiss(admin, applied, dismissed);

  // The next morning the second member gets the last reminder, and only once.
  for (const sent of [1, 0]) {
    const summary = await runJobsAt(admin, mailpit, nextMorning(EARLY_NOW));
    expect(summary.errors).toEqual([]);
    expect(summary.emails.sent).toEqual({
      renewal_reminder: 0,
      renewal_last_reminder: sent,
      membership_lapsed: 0,
    });
    expect(await subjects(applied)).toEqual([]);
    expect(await subjects(dismissed)).toEqual([
      "Last reminder: your membership ends on October 22, 2000",
    ]);
    expect(await subjects(onAutoRenew)).toEqual(notice);
  }

  for (const { address } of [applied, dismissed, onAutoRenew]) await clearInbox(request, address);
}

/** The classifieds test's clock and addresses, apart from the membership test's. */
const LISTINGS_NOW = new Date("2002-03-15T13:00:00Z");
const LISTINGS_PREFIX = "daily-jobs-listings.";

test("takes down listings whose time is up and reminds posters once", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await deleteTestMembers(admin, LISTINGS_PREFIX);
  try {
    await remindsAndTakesDown(request, admin);
  } finally {
    await deleteTestMembers(admin, LISTINGS_PREFIX);
  }
});

async function remindsAndTakesDown(request: APIRequestContext, admin: SupabaseClient) {
  const address = `${LISTINGS_PREFIX}${randomBytes(4).toString("hex")}.poster@example.com`;
  await clearInbox(request, address);
  const { data, error } = await admin.auth.admin.createUser({
    email: address,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: "Sam" },
  });
  expect(error).toBeNull();
  const posterId = data.user!.id;

  // Live listings, as a moderator's approval leaves them: one whose 60 days ended yesterday, one
  // that ends in 3 days (inside the 5-day reminder) and one that ends next month.
  const listing = (title: string, expiresAt: string) =>
    ({ category: "gear", title, body: "Details.", status: "live", expiresAt }) as const;
  const poster = { id: posterId, email: address, password: PASSWORD };
  const listingIds = await addListings(admin, poster, [
    listing("Ended yesterday", "2002-03-14T18:00:00Z"),
    listing("Ends in 3 days", "2002-03-18T18:00:00Z"),
    listing("Ends next month", "2002-04-20T17:00:00Z"),
  ]);
  const endsIn3Days = listingIds[1];
  const statuses = async () => {
    const { data: now, error: readError } = await admin
      .from("listings")
      .select("title, status")
      .eq("profile_id", posterId)
      .order("expires_at");
    expect(readError).toBeNull();
    return now;
  };

  const mailpit = createMailpitSender({ url: MAILPIT_URL, from: "onboarding@resend.dev" });
  const first = await runJobsAt(admin, mailpit, LISTINGS_NOW);

  expect(first.errors).toEqual([]);
  expect(first.listings).toEqual({
    expired: 1,
    deleted: 0,
    photosDeleted: 0,
    reminders: { sent: 1, failed: 0, claimedElsewhere: 0, deferred: 0 },
  });
  expect(await statuses()).toEqual([
    { title: "Ended yesterday", status: "expired" },
    { title: "Ends in 3 days", status: "live" },
    { title: "Ends next month", status: "live" },
  ]);
  const emails = await emailsTo(request, address);
  expect(emails.map((email) => email.Subject)).toEqual(["Your classified listing expires soon"]);
  const message = (await (
    await request.get(`${MAILPIT_URL}/api/v1/message/${emails[0].ID}`)
  ).json()) as { HTML: string; Text: string };
  // Mailpit hands the text part back with CRLF line ends.
  expect(message.Text).toMatch(/Listing +Ends in 3 days\r?\n/);
  expect(message.Text).toMatch(/Expires on +March 18, 2002\r?\n/);
  expect(message.HTML).toContain(
    `href="http://localhost:3000/account/listings?renew=${endsIn3Days}"`,
  );

  // Its claim records Mailpit's id for it.
  const { data: claims, error: claimError } = await admin
    .from("listing_reminders")
    .select("listing_id, expires_at, sent_at, provider_id")
    .in("listing_id", listingIds);
  expect(claimError).toBeNull();
  expect(claims).toHaveLength(1);
  expect(claims![0].listing_id).toBe(endsIn3Days);
  expect(new Date(claims![0].expires_at).toISOString()).toBe("2002-03-18T18:00:00.000Z");
  expect(claims![0].provider_id).toBe(emails[0].ID);
  expect(claims![0].sent_at).not.toBeNull();

  // The same day again: nothing more.
  const second = await runJobsAt(admin, mailpit, LISTINGS_NOW);

  expect(second.errors).toEqual([]);
  expect(second.listings).toEqual({
    expired: 0,
    deleted: 0,
    photosDeleted: 0,
    reminders: { sent: 0, failed: 0, claimedElsewhere: 0, deferred: 0 },
  });
  expect(await emailsTo(request, address)).toHaveLength(1);

  await clearInbox(request, address);
}

/** The deletion test's clock and addresses, apart from the other tests'. */
const DELETION_NOW = new Date("2002-09-15T13:00:00Z");
const DELETION_PREFIX = "daily-jobs-deletion.";

test("deletes a listing 30 days after it came down, with its photos, or the photos a run later", async ({}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await deleteTestMembers(admin, DELETION_PREFIX);
  const photos: string[] = [];
  try {
    await deletesOldListings(admin, photos);
  } finally {
    // Gone by now, unless the test failed on the way.
    await admin.storage.from("listing-photos").remove(photos);
    await admin.from("listing_photo_deletions").delete().in("photo_path", photos);
    await deleteTestMembers(admin, DELETION_PREFIX);
  }
});

/** Adds the photos it uploads to `photos`, for the caller to clean up. */
async function deletesOldListings(admin: SupabaseClient, photos: string[]) {
  const email = `${DELETION_PREFIX}${randomBytes(4).toString("hex")}.poster@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const posterId = data.user!.id;
  const bucket = admin.storage.from("listing-photos");

  // Two listings that have come down: one 30 days ago, with three photos, and one 29, with one.
  for (const [title, expiresAt, count] of [
    ["Down for 30 days", "2002-08-16T17:00:00Z", 3],
    ["Down for 29 days", "2002-08-17T17:00:00Z", 1],
  ] as const) {
    const itsPhotos = Array.from({ length: count }, () => `${posterId}/${randomUUID()}.png`);
    for (const photo of itsPhotos) {
      const { error: uploadError } = await bucket.upload(photo, Buffer.from("A photo"), {
        contentType: "image/png",
      });
      expect(uploadError).toBeNull();
      photos.push(photo);
    }
    await addListings(admin, { id: posterId, email, password: PASSWORD }, [
      {
        category: "gear",
        title,
        body: "Details.",
        photo_paths: itsPhotos,
        status: "expired",
        expiresAt,
      },
    ]);
  }

  /** The listings and photos the poster still has, and the photos still noted for deletion. */
  const left = async () => {
    const listings = await admin.from("listings").select("title").eq("profile_id", posterId);
    const files = await bucket.list(posterId);
    const noted = await admin
      .from("listing_photo_deletions")
      .select("photo_path")
      .in("photo_path", photos);
    expect([listings.error, files.error, noted.error]).toEqual([null, null, null]);
    return {
      listings: listings.data!.map((row) => row.title),
      photos: files.data!.map((file) => `${posterId}/${file.name}`).sort(),
      noted: noted.data!.map((row) => row.photo_path).sort(),
    };
  };
  const oldPhotos = photos.slice(0, 3).sort();
  const newerPhoto = photos[3];
  const send: SendEmail = async () => {
    throw new Error("No email is due");
  };

  // While Storage can't be reached, the listing goes and its photos are noted.
  const withoutStorage = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url, init) => {
        if (String(url).includes("/storage/v1/")) throw new Error("connection refused");
        return fetch(url, init);
      },
    },
  });
  const first = await runJobsAt(withoutStorage, send, DELETION_NOW);

  expect(first.errors).toEqual([
    "Deleting the deleted listings' photos failed, so the next run tries again: Storage: connection refused",
  ]);
  expect(first.listings).toMatchObject({ expired: 0, deleted: 1, photosDeleted: 0 });
  expect(await left()).toEqual({
    listings: ["Down for 29 days"],
    photos: [...photos].sort(),
    noted: oldPhotos,
  });

  // The next run, with Storage back, deletes those photos and no other.
  const second = await runJobsAt(admin, send, DELETION_NOW);

  expect(second.errors).toEqual([]);
  expect(second.listings).toMatchObject({ expired: 0, deleted: 0, photosDeleted: 3 });
  expect(await left()).toEqual({
    listings: ["Down for 29 days"],
    photos: [newerPhoto],
    noted: [],
  });

  // The next morning the other listing's 30 days are over: it goes with its photo, in one run.
  const third = await runJobsAt(admin, send, nextMorning(DELETION_NOW));

  expect(third.errors).toEqual([]);
  expect(third.listings).toMatchObject({ expired: 0, deleted: 1, photosDeleted: 1 });
  expect(await left()).toEqual({ listings: [], photos: [], noted: [] });
}

/** The former members test's clock and addresses, apart from the other tests'. */
const FORMER_NOW = new Date("2002-10-15T13:00:00Z");
const FORMER_PREFIX = "daily-jobs-former.";

test("deletes a former member's records after 5 years, and no sooner, with their name on their gigs", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await deletePaidMembers(admin, FORMER_PREFIX);
  const made: Made = { ids: [], photos: [], gigs: [] };
  try {
    await deletesFormerMembers(admin, request, made);
  } finally {
    // Gone by now, unless the test failed on the way. The payments with no member are among the
    // ones deletePaidMembers deletes.
    await admin.storage.from("listing-photos").remove(made.photos);
    await admin.from("listing_photo_deletions").delete().in("photo_path", made.photos);
    await admin.from("gig_sender_removals").delete().in("profile_id", made.ids);
    await deleteFromStandIn(request, made.gigs);
    await admin.from("mailerlite_subscribers").delete().like("email", `${FORMER_PREFIX}%`);
    await deletePaidMembers(admin, FORMER_PREFIX);
  }
});

/** What the former members test made, for it to clean up: account ids, photos and gigs. */
type Made = { ids: string[]; photos: string[]; gigs: string[] };

async function deletesFormerMembers(
  admin: SupabaseClient,
  request: APIRequestContext,
  { ids, photos, gigs }: Made,
) {
  const run = randomBytes(4).toString("hex");
  const bucket = admin.storage.from("listing-photos");
  // One membership ended 5 years and a day ago, the other 5 years ago today.
  const [over, lastDay] = [`${FORMER_PREFIX}${run}.over`, `${FORMER_PREFIX}${run}.last-day`];
  for (const [name, expiresAt] of [
    [over, "1997-10-14T17:00:00Z"],
    [lastDay, "1997-10-15T17:00:00Z"],
  ]) {
    const email = `${name}@example.com`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    expect(error).toBeNull();
    const id = data.user!.id;
    ids.push(id);
    const { error: updateError } = await admin
      .from("profiles")
      .update({ level: "artist", status: "lapsed", expires_at: expiresAt })
      .eq("id", id);
    expect(updateError).toBeNull();
    const { error: paymentError } = await admin.from("payments").insert({
      profile_id: id,
      kind: "zeffy",
      amount_cents: 5000,
      paid_at: "1996-10-14T17:00:00Z",
      level: "artist",
      period_end: expiresAt,
      zeffy_payment_id: name,
      zeffy_details: { buyer: { email } },
    });
    expect(paymentError).toBeNull();
    // A listing a moderator took down stays until its poster deletes it, and so does its photo.
    const photo = `${id}/${randomUUID()}.png`;
    const { error: uploadError } = await bucket.upload(photo, Buffer.from("A photo"), {
      contentType: "image/png",
    });
    expect(uploadError).toBeNull();
    photos.push(photo);
    await addListings(admin, { id, email, password: PASSWORD }, [
      {
        category: "gear",
        title: "Taken down",
        body: "Details.",
        photo_paths: [photo],
        status: "rejected",
        rejectReason: "Not music gear.",
      },
    ]);
  }

  // Payments with no member: one closed as unmatched on Payment review, paid 5 years and a day ago;
  // one whose member's account staff deleted, paid 5 years ago today; and one paid 5 years and a
  // day ago that still waits on the review list.
  const withoutMember = {
    closed: `${FORMER_PREFIX}${run}.no-member-closed`,
    lastDay: `${FORMER_PREFIX}${run}.no-member-last-day`,
    waiting: `${FORMER_PREFIX}${run}.no-member-waiting`,
  };
  const reviewed = { reviewed_at: "1997-10-20T17:00:00Z", review_outcome: "dismissed" };
  for (const [name, paidAt, review] of [
    [withoutMember.closed, "1997-10-14T17:00:00Z", { review_reason: "unmatched", ...reviewed }],
    [withoutMember.lastDay, "1997-10-15T17:00:00Z", {}],
    [withoutMember.waiting, "1997-10-14T17:00:00Z", { review_reason: "unmatched" }],
  ] as const) {
    const { error } = await admin.from("payments").insert({
      profile_id: null,
      kind: "zeffy",
      amount_cents: 3000,
      paid_at: paidAt,
      level: "individual",
      zeffy_payment_id: name,
      zeffy_details: { buyer: { email: `${name}@example.com` } },
      ...("review_reason" in review ? { flagged_at: paidAt } : {}),
      ...review,
    });
    expect(error).toBeNull();
  }

  // Each sent a gig from My Account. Sanity has `over`'s as the published event, with a draft an
  // editor started and a copy in a release; `lastDay` sent theirs as their venue's director, and an
  // editor hasn't looked at it yet. Another member's gig keeps its name.
  const gig = (
    id: string,
    profileId: string,
    name: string,
    more: Record<string, unknown> = {},
  ) => ({
    _id: id,
    _type: "event",
    title: `A former member's gig ${run}`,
    slug: { _type: "slug", current: `e2e-former-gig-${run}-${name.toLowerCase()}` },
    start: "1997-06-14T01:00:00Z",
    recurrence: { frequency: "none" },
    venue: { _type: "reference", _ref: VENUES.open.id },
    category: "concert",
    visibility: { _type: "visibility", audience: "everyone" },
    submissionStatus: "published",
    submittedBy: { profileId, name: `${name} ${run}` },
    ...more,
  });
  const directorOf = { _type: "reference", _ref: VENUES.open.id, _weak: true };
  const sent = [
    gig(`e2e-former-gig-${run}-over`, ids[0]!, "Over"),
    gig(`drafts.e2e-former-gig-${run}-over`, ids[0]!, "Over", { title: `Edited ${run}` }),
    gig(`versions.r${run}.e2e-former-gig-${run}-over`, ids[0]!, "Over"),
    gig(`drafts.e2e-former-gig-${run}-last-day`, ids[1]!, "LastDay", {
      submissionStatus: "pending",
      submittedBy: { profileId: ids[1], name: `LastDay ${run}`, directorOf },
    }),
    gig(`drafts.e2e-former-gig-${run}-other`, randomUUID(), "Other", {
      submissionStatus: "pending",
    }),
  ];
  gigs.push(...sent.map((doc) => doc._id));
  await writeToStandIn(
    request,
    sent.map((doc) => ({ createOrReplace: doc })),
  );
  // The website's own code, with the write token playwright.config.ts gives it.
  const gigSenders = createGigSenderStore({
    projectId: "e2estandin",
    dataset: "development",
    token: WRITE_TOKEN,
    apiHost: SANITY_STAND_IN_URL,
  });

  // Both are in MailerLite as lapsed members.
  const mailerLite = fakeMailerLite();
  const sync = () =>
    syncMailerLite({
      client: createMailerLiteClient({ apiKey: FAKE_API_KEY, fetch: mailerLite.fetch }),
      store: createMailerLiteStore(admin),
      profileIds: ids,
    });
  expect(await sync()).toMatchObject({ synced: 2, errors: [] });

  /**
   * What's left of the two members, by name, of the payments with no member, and of the gigs: each
   * one's ID and the name under "Submitted by", or null once it's off.
   */
  const left = async () => {
    const accounts = await Promise.all(ids.map((id) => admin.auth.admin.getUserById(id)));
    const profiles = await admin.from("profiles").select("email").in("id", ids).order("email");
    const payments = await admin
      .from("payments")
      .select("zeffy_payment_id, profile_id")
      .like("zeffy_payment_id", `${FORMER_PREFIX}${run}%`)
      .order("zeffy_payment_id");
    const noted = await admin
      .from("gig_sender_removals")
      .select("profile_id")
      .in("profile_id", ids);
    const files = await Promise.all(ids.map((id) => bucket.list(id)));
    const errors = [
      profiles.error,
      payments.error,
      noted.error,
      ...files.map(({ error }) => error),
    ];
    expect(errors).toEqual([null, null, null, null, null]);
    const paid = (member: boolean) =>
      payments
        .data!.filter((row) => (row.profile_id !== null) === member)
        .map((row) => row.zeffy_payment_id);
    return {
      accounts: accounts.flatMap(({ data }) => (data.user ? [data.user.email] : [])).sort(),
      profiles: profiles.data!.map((row) => row.email),
      payments: paid(true),
      withoutMember: paid(false),
      photos: files.map(({ data }) => data!.length),
      lapsedInMailerLite: mailerLite.membersOf(MEMBER_GROUPS.lapsed),
      noted: noted.data!.length,
      gigs: Object.fromEntries(
        (
          await queryStandIn<{ _id: string; sender: string | null }[]>(
            request,
            `*[_id in $gigs]{ _id, "sender": submittedBy.name }`,
            { gigs },
          )
        ).map(({ _id, sender }) => [_id, sender]),
      ),
    };
  };
  const all = [lastDay, over];
  const addresses = all.map((name) => `${name}@example.com`);
  /** The names on the gigs, while still there. */
  const names = {
    over: `Over ${run}`,
    lastDay: `LastDay ${run}`,
    other: `Other ${run}`,
  };
  const gigsNaming = (over: string | null, lastDay: string | null) => ({
    [`e2e-former-gig-${run}-over`]: over,
    [`drafts.e2e-former-gig-${run}-over`]: over,
    [`versions.r${run}.e2e-former-gig-${run}-over`]: over,
    [`drafts.e2e-former-gig-${run}-last-day`]: lastDay,
    [`drafts.e2e-former-gig-${run}-other`]: names.other,
  });
  expect(await left()).toEqual({
    accounts: addresses,
    profiles: addresses,
    payments: all,
    withoutMember: [withoutMember.closed, withoutMember.lastDay, withoutMember.waiting],
    photos: [1, 1],
    lapsedInMailerLite: addresses,
    noted: 0,
    gigs: gigsNaming(names.over, names.lastDay),
  });
  const send: SendEmail = async () => {
    throw new Error("No email is due");
  };

  // While the website can't write to Sanity, the names wait in the notes.
  const first = await runJobsAt(admin, send, FORMER_NOW);

  expect(first.errors).toEqual([]);
  expect(first.formerMembers).toEqual({
    deleted: 1,
    failed: 0,
    deferred: 0,
    paymentsWithoutMember: 1,
    gigNames: "off",
  });
  expect(first.listings).toMatchObject({ expired: 0, deleted: 0, photosDeleted: 1 });
  // Counts only: nothing in the summary says who it was.
  for (const personal of [...ids, run]) expect(JSON.stringify(first)).not.toContain(personal);
  // Their MailerLite record outlives them, so the sync takes them out of the member groups. They
  // stay a subscriber: the newsletter is their own choice.
  expect(await sync()).toMatchObject({ synced: 0, removed: 1, errors: [] });
  expect(mailerLite.subscriber(`${over}@example.com`)?.groups.size).toBe(0);
  const overDeleted = {
    accounts: [`${lastDay}@example.com`],
    profiles: [`${lastDay}@example.com`],
    payments: [lastDay],
    withoutMember: [withoutMember.lastDay, withoutMember.waiting],
    photos: [0, 1],
    lapsedInMailerLite: [`${lastDay}@example.com`],
  };
  expect(await left()).toEqual({
    ...overDeleted,
    noted: 1,
    gigs: gigsNaming(names.over, names.lastDay),
  });

  // Once it can, the next run takes their name off every copy of their gig. The events stay.
  const named = await runJobsAt(admin, send, FORMER_NOW, false, gigSenders);

  expect(named.errors).toEqual([]);
  expect(named.formerMembers).toEqual({
    deleted: 0,
    failed: 0,
    deferred: 0,
    paymentsWithoutMember: 0,
    gigNames: { removed: 1, failed: 0, deferred: 0 },
  });
  for (const personal of [...ids, run]) expect(JSON.stringify(named)).not.toContain(personal);
  expect(await left()).toEqual({
    ...overDeleted,
    noted: 0,
    gigs: gigsNaming(null, names.lastDay),
  });
  // Nothing on them says who sent them: not the account, nor the venue they direct.
  const [published] = await queryStandIn<Record<string, unknown>[]>(request, `*[_id == $id]`, {
    id: `e2e-former-gig-${run}-over`,
  });
  expect(published).toMatchObject({ title: `A former member's gig ${run}`, start: sent[0]!.start });
  expect(JSON.stringify(published)).not.toContain(ids[0]!);

  // The next morning the other's last day is over: their records and their name go in one run.
  const second = await runJobsAt(admin, send, nextMorning(FORMER_NOW), false, gigSenders);

  expect(second.errors).toEqual([]);
  expect(second.formerMembers).toEqual({
    deleted: 1,
    failed: 0,
    deferred: 0,
    paymentsWithoutMember: 1,
    gigNames: { removed: 1, failed: 0, deferred: 0 },
  });
  expect(await sync()).toMatchObject({ synced: 0, removed: 1, errors: [] });
  expect(await left()).toEqual({
    accounts: [],
    profiles: [],
    payments: [],
    // Until staff close its flag.
    withoutMember: [withoutMember.waiting],
    photos: [0, 0],
    lapsedInMailerLite: [],
    noted: 0,
    gigs: gigsNaming(null, null),
  });
  const [directed] = await queryStandIn<Record<string, unknown>[]>(request, `*[_id == $id]`, {
    id: `drafts.e2e-former-gig-${run}-last-day`,
  });
  expect(directed).toMatchObject({ submissionStatus: "pending" });
  expect(directed).not.toHaveProperty("submittedBy");
}

test("the daily jobs' route runs nothing without the secret", async ({ request }, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  // 503 while CRON_SECRET isn't set (as in these tests), 401 when it is.
  const attempts: Record<string, string>[] = [{}, { authorization: "Bearer not-the-secret" }];
  for (const headers of attempts) {
    const response = await request.post("/api/cron/daily", { headers });
    expect([401, 503]).toContain(response.status());
  }
  // Netlify's scheduled function posts; nothing else runs the jobs.
  expect((await request.get("/api/cron/daily")).status()).toBe(405);
});
