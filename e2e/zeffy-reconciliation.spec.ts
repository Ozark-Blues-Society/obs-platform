import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createMailpitSender } from "../lib/email/send";
import { recurringMembershipPayment } from "../lib/zeffy/fixtures";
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

test.afterAll(async () => {
  const db = admin();
  await db.from("payments").delete().in("zeffy_payment_id", [paymentId, refusedPaymentId]);
  if (runIds.length > 0) await db.from("zeffy_reconciliations").delete().in("id", runIds);
  const { data } = await db.from("profiles").select("id").eq("email", email);
  for (const { id } of data ?? []) await db.auth.admin.deleteUser(id);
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
