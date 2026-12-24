import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createMailpitSender } from "../lib/email/send";
import { recurringMembershipPayment } from "../lib/zeffy/fixtures";
import { parseMembershipPayment } from "../lib/zeffy/membership";
import {
  createPaymentStore,
  createSignInLinks,
  createZeffyEventStore,
} from "../lib/zeffy/payment-store";
import { reconcileZeffyPayments, type ReconciliationDeps } from "../lib/zeffy/reconcile";
import { createReconciliationStore } from "../lib/zeffy/reconciliation-store";
import { createWelcomeSender } from "../lib/zeffy/welcome";
import { emailsTo, MAILPIT_URL } from "./support/mailpit";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// The nightly Zeffy reconciliation (backlog M-5) against the local database and Mailpit: its own
// records (zeffy_reconciliations), the payments it applies, and the welcome email. Zeffy itself is
// stood in for by a list of fixtures (Zeffy has no test mode, CLAUDE.md), and the step runs here in
// the test, not through the daily route, which works across every member on the real clock. The
// webhook's waiting events are left to the app: other tests' deliveries may be in the store.
// No page, so it runs once, in the desktop project.

const admin = (): SupabaseClient =>
  createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const email = `zeffy-reconciliation.${randomUUID().slice(0, 8)}@example.com`;
const paymentId = randomUUID();
// An address Supabase Auth won't make an account for (it refuses accents).
const refusedEmail = `zeffy-reconciliation.josé.${randomUUID().slice(0, 8)}@example.com`;
const refusedPaymentId = randomUUID();
const runIds: number[] = [];
// The auto-renew test's members and their payments (op-0vy.54).
const renewalMembers: { id: string; zeffyPaymentId: string }[] = [];

test.afterAll(async () => {
  const db = admin();
  await db
    .from("payments")
    .delete()
    .in("zeffy_payment_id", [
      paymentId,
      refusedPaymentId,
      ...renewalMembers.map((member) => member.zeffyPaymentId),
    ]);
  if (runIds.length > 0) await db.from("zeffy_reconciliations").delete().in("id", runIds);
  const { data } = await db.from("profiles").select("id").eq("email", email);
  for (const { id } of [...(data ?? []), ...renewalMembers]) await db.auth.admin.deleteUser(id);
});

test("a payment whose webhook never came is applied by the reconciliation, once", async ({
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");
  const db = admin();
  const created = Math.floor(Date.now() / 1000) - 3600;
  const payment = {
    ...recurringMembershipPayment,
    id: paymentId,
    created,
    buyer: { ...recurringMembershipPayment.buyer, email, first_name: "Rhea", last_name: "Conn" },
    recurring: null,
  };
  const refused = {
    ...payment,
    id: refusedPaymentId,
    buyer: { ...payment.buyer, email: refusedEmail },
  };
  const asked: unknown[] = [];
  const runs = createReconciliationStore(db);
  const events = createZeffyEventStore(db);
  const deps: ReconciliationDeps = {
    store: createPaymentStore(db),
    // Other tests' webhook deliveries are the app's to process.
    events: { ...events, claim: async () => [] },
    sendWelcome: createWelcomeSender({
      send: createMailpitSender({ url: MAILPIT_URL, from: "onboarding@resend.dev" }),
      siteUrl: "http://localhost:3000",
      benefits: async () => [],
      signInLink: createSignInLinks(db, "http://localhost:3000"),
    }),
    zeffy: {
      listPaymentRecords: async (filters) => {
        asked.push(filters);
        // The second record is one the rules can't read, and the third one's buyer address is one
        // Supabase Auth refuses: neither may hold up the others, or keep the run from finishing.
        return [payment, { id: "unreadable" }, refused];
      },
      getPaymentRecord: async () => null,
    },
    runs: {
      ...runs,
      startRun: async (startedAt, createdFrom) => {
        const id = await runs.startRun(startedAt, createdFrom);
        runIds.push(id);
        return id;
      },
      // Other tests' members on auto-renew aren't this test's to read again.
      renewalsToCheck: async () => [],
    },
  };

  const now = new Date();
  const first = await reconcileZeffyPayments(deps, { now, deadline: Date.now() + 20_000 });

  expect(first.payments).toMatchObject({
    seen: 3,
    applied: 1,
    flagged: 1,
    unreadable: 1,
    failed: 0,
    deferred: 0,
  });
  expect(first.complete).toBe(true);
  expect(first.errors).toEqual([expect.stringContaining("Zeffy payment unreadable can't be read")]);
  // The refused address's payment waits on the review list as unmatched, with no account made and
  // so no welcome email.
  const { data: flagged } = await db
    .from("payments")
    .select("review_reason, profile_id, level, period_end, welcome_due")
    .eq("zeffy_payment_id", refusedPaymentId);
  expect(flagged).toEqual([
    {
      review_reason: "unmatched",
      profile_id: null,
      level: "individual",
      period_end: null,
      welcome_due: false,
    },
  ]);
  const { data: noAccount } = await db.from("profiles").select("id").eq("email", refusedEmail);
  expect(noAccount).toEqual([]);
  const { data: profile } = await db
    .from("profiles")
    .select("level, status, expires_at, joined_at, first_name")
    .eq("email", email)
    .single();
  expect(profile).toMatchObject({ level: "individual", status: "active", first_name: "Rhea" });
  expect(new Date(profile!.joined_at)).toEqual(new Date(created * 1000));
  await expect
    .poll(async () => (await emailsTo(request, email)).map((message) => message.Subject))
    .toEqual(["Welcome to the Ozark Blues Society"]);

  // The run is recorded as finished, so the next one asks from it, less two days.
  const { data: recorded } = await db
    .from("zeffy_reconciliations")
    .select("started_at, finished_at, payments_seen")
    .in("id", runIds);
  expect(recorded).toEqual([
    expect.objectContaining({ finished_at: expect.any(String), payments_seen: 3 }),
  ]);
  const second = await reconcileZeffyPayments(deps, {
    now: new Date(now.getTime() + 1_000),
    deadline: Date.now() + 20_000,
  });
  expect(asked[1]).toEqual({
    created: { gte: new Date(new Date(recorded![0].started_at).getTime() - 2 * 86_400_000) },
  });
  // Seen again in the overlap: nothing changes, and no second welcome email.
  expect(second.payments).toMatchObject({ applied: 0, flagged: 0, unchanged: 2, failed: 0 });
  expect(second.complete).toBe(true);
  const { data: again } = await db
    .from("profiles")
    .select("expires_at")
    .eq("email", email)
    .single();
  expect(again!.expires_at).toBe(profile!.expires_at);
  expect(await emailsTo(request, email)).toHaveLength(1);
});

test("a renewal cancelled in Zeffy turns the member's auto-renew off at the next reconciliation", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");
  const db = admin();
  const now = new Date();
  const day = 86_400_000;
  // A year ago they joined with yearly auto-renew; their memberships end in 20 days.
  const paidAt = new Date(now.getTime() - 345 * day);
  const expiresAt = new Date(now.getTime() + 20 * day);
  const joined = {
    ...recurringMembershipPayment,
    created: Math.floor(paidAt.getTime() / 1000),
    recurring: {
      ...recurringMembershipPayment.recurring!,
      current_period_end: Math.floor(expiresAt.getTime() / 1000),
    },
  };
  // What Zeffy says now: Cancel Renewal marks the payments Stopped, in the payment's status or
  // its subscription's. The third member didn't cancel.
  const shapes = [
    (payment: typeof joined) => ({ ...payment, status: "stopped" }),
    (payment: typeof joined) => ({
      ...payment,
      recurring: { ...payment.recurring, status: "cancelled" },
    }),
    (payment: typeof joined) => payment,
  ];
  const copies = new Map<string, unknown>();
  for (const shape of shapes) {
    const address = `zeffy-renewal.${randomUUID().slice(0, 8)}@example.com`;
    const { data: made, error } = await db.auth.admin.createUser({
      email: address,
      email_confirm: true,
    });
    expect(error).toBeNull();
    const member = { id: made.user!.id, zeffyPaymentId: randomUUID() };
    renewalMembers.push(member);
    const copy = {
      ...joined,
      id: member.zeffyPaymentId,
      buyer: { ...joined.buyer, email: address },
    };
    copies.set(member.zeffyPaymentId, shape(copy));
    const { error: profileError } = await db
      .from("profiles")
      .update({
        level: "individual",
        status: "expiring",
        expires_at: expiresAt.toISOString(),
        joined_at: paidAt.toISOString(),
        auto_renew: true,
      })
      .eq("id", member.id);
    expect(profileError).toBeNull();
    const { error: paymentError } = await db.from("payments").insert({
      profile_id: member.id,
      kind: "zeffy",
      amount_cents: copy.amount,
      paid_at: paidAt.toISOString(),
      level: "individual",
      period_end: expiresAt.toISOString(),
      zeffy_payment_id: member.zeffyPaymentId,
      zeffy_details: (parseMembershipPayment(copy) as { payment: unknown }).payment,
    });
    expect(paymentError).toBeNull();
  }
  const mine = new Set(renewalMembers.map((member) => member.zeffyPaymentId));
  const read: string[] = [];
  const runs = createReconciliationStore(db);
  const events = createZeffyEventStore(db);
  const deps: ReconciliationDeps = {
    store: createPaymentStore(db),
    events: { ...events, claim: async () => [] },
    sendWelcome: async () => {
      throw new Error("No welcome email here");
    },
    zeffy: {
      // No new payments: the members paid a year ago, long before any run's window.
      listPaymentRecords: async () => [],
      getPaymentRecord: async (id) => {
        read.push(id);
        return copies.get(id) ?? null;
      },
    },
    runs: {
      ...runs,
      // The real list, down to this test's members: other tests' are theirs. The run itself isn't
      // recorded, so the other test's window stays its own.
      renewalsToCheck: async (from, until) =>
        (await runs.renewalsToCheck(from, until, 1000)).filter((each) =>
          mine.has(each.zeffyPaymentId),
        ),
      lastFinishedRun: async () => null,
      startRun: async () => 0,
      finishRun: async () => {},
      notInZeffy: async () => [],
      prune: async () => {},
    },
  };

  const summary = await reconcileZeffyPayments(deps, { now, deadline: Date.now() + 20_000 });

  expect(summary.errors).toEqual([]);
  expect(summary.renewals).toEqual({ checked: 3, stopped: 2, failed: 0, deferred: 0 });
  expect(read.sort()).toEqual([...mine].sort());
  const { data: profiles } = await db
    .from("profiles")
    .select("id, auto_renew, level, status, expires_at")
    .in(
      "id",
      renewalMembers.map((member) => member.id),
    );
  const byId = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  const [stopped, cancelled, renewing] = renewalMembers.map((member) => byId.get(member.id));
  // Auto-renew is off for the two who cancelled, and nothing else about their membership changed.
  for (const profile of [stopped, cancelled]) {
    expect(profile).toMatchObject({ auto_renew: false, level: "individual", status: "expiring" });
    expect(new Date(profile!.expires_at)).toEqual(expiresAt);
  }
  expect(renewing).toMatchObject({ auto_renew: true, level: "individual" });
  const { data: payments } = await db
    .from("payments")
    .select("zeffy_payment_id, period_end, review_reason, renewal_checked_at, zeffy_details")
    .in("zeffy_payment_id", [...mine]);
  expect(payments).toHaveLength(3);
  for (const payment of payments ?? []) {
    // Not flagged, its period stands, and the run recorded when it read it again.
    expect(payment.review_reason).toBeNull();
    expect(new Date(payment.period_end)).toEqual(expiresAt);
    expect(new Date(payment.renewal_checked_at)).toEqual(now);
  }
  const stoppedPayment = payments!.find(
    (payment) => payment.zeffy_payment_id === renewalMembers[0].zeffyPaymentId,
  );
  expect(stoppedPayment!.zeffy_details).toMatchObject({ status: "stopped" });

  // The next morning only the member still on auto-renew is read again.
  read.length = 0;
  const next = await reconcileZeffyPayments(deps, {
    now: new Date(now.getTime() + day),
    deadline: Date.now() + 20_000,
  });
  expect(next.renewals).toEqual({ checked: 1, stopped: 0, failed: 0, deferred: 0 });
  expect(read).toEqual([renewalMembers[2].zeffyPaymentId]);
});
