import "server-only";
import { getEmailSender } from "@/lib/email/send";
import { serverEnv } from "@/lib/env/server";
import { syncMembersToMailerLite } from "@/lib/mailerlite/on-change";
import { siteUrl } from "@/lib/site/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { levelBenefits } from "@/sanity/content/level-benefits";
import { getZeffyClient, type ZeffyClient } from "./client";
import { upsertZeffyContact } from "./contacts";
import { createOfflinePaymentStore } from "./offline-payment-store";
import { writeOfflinePaymentToZeffy } from "./offline-payments";
import { createPaymentStore, createSignInLinks, createZeffyEventStore } from "./payment-store";
import { processZeffyEvents, type EventDeps, type NewMember } from "./payments";
import { reconcileZeffyPayments, type ReconciliationSummary } from "./reconcile";
import { createReconciliationStore } from "./reconciliation-store";
import { createWelcomeSender } from "./welcome";

// Processing the Zeffy webhook's stored events (lib/zeffy/payments.ts) and the nightly
// reconciliation (lib/zeffy/reconcile.ts) with the real services: the database with the service
// role, Zeffy's API (once ZEFFY_API_KEY is set), the site's email sender, and Sanity for the welcome
// email's benefits.

/** How long one run may keep starting events; the next run (or the daily job) does the rest. */
const RUN_BUDGET_MS = 20_000;
/** Events one run takes at most. A webhook brings one; more wait only after an outage. */
const EVENTS_PER_RUN = 10;

/** The services processZeffyEvents works with, for this environment. */
export function zeffyEventDeps(deadline: number): EventDeps & { zeffy: ZeffyClient | null } {
  const supabase = createAdminClient();
  const site = siteUrl();
  return {
    store: createPaymentStore(supabase),
    events: createZeffyEventStore(supabase),
    zeffy: getZeffyClient({ deadline }),
    sendWelcome: createWelcomeSender({
      // Read when an email goes out, so a missing email setting fails only the welcome email: the
      // membership is recorded either way, and the email is tried again with the event.
      send: (email) =>
        getEmailSender(serverEnv("EMAIL_FROM", "RESEND_API_KEY", "MAILPIT_URL"))(email),
      siteUrl: site,
      benefits: levelBenefits,
      signInLink: createSignInLinks(supabase, site),
    }),
  };
}

/**
 * Processes the stored events that haven't been processed, then syncs the changed members'
 * MailerLite groups and gives each new member's Zeffy contact their name (Z-4). The webhook runs it
 * after each answer (in next/server's after()). Never throws: it logs what failed, and the event is
 * tried again by the next run.
 */
export async function processStoredZeffyEvents(): Promise<void> {
  const deadline = Date.now() + RUN_BUDGET_MS;
  let deps: EventDeps;
  try {
    deps = zeffyEventDeps(deadline);
  } catch (error) {
    // A missing setting: the service role key or the site's address.
    console.error(
      "Processing the Zeffy events couldn't start:",
      error instanceof Error ? error.message : error,
    );
    return;
  }
  const newMembers: NewMember[] = [];
  const summary = await processZeffyEvents(deps, {
    limit: EVENTS_PER_RUN,
    deadline,
    onCreated: (member) => newMembers.push(member),
  });
  if (summary.changedProfiles.length > 0) {
    await syncMembersToMailerLite(summary.changedProfiles);
  }
  // Each upsert does nothing while ZEFFY_API_KEY is unset, and never throws.
  await Promise.all(newMembers.map((member) => upsertZeffyContact({ ...member, phone: null })));
  if (summary.errors.length > 0) {
    console.error(`Processing the Zeffy events ran with errors: ${JSON.stringify(summary)}`);
  }
}

/**
 * The daily job's Zeffy step (lib/jobs/daily.ts), or undefined while ZEFFY_API_KEY isn't set: the
 * step is off then, and the summary says so. Zeffy's requests stop waiting at `deadline`.
 */
export function zeffyReconciliationJob(
  deadline: number,
): ((run: { now: Date; deadline: number }) => Promise<ReconciliationSummary>) | undefined {
  const deps = zeffyEventDeps(deadline);
  const zeffy = deps.zeffy;
  if (zeffy === null) return undefined;
  const supabase = createAdminClient();
  const runs = createReconciliationStore(supabase);
  const offline = createOfflinePaymentStore(supabase);
  // Check and cash payments from the members screen (A-1) that aren't in Zeffy yet: each is
  // written again, or found in Zeffy if an earlier write may have gone through.
  const writeOfflinePayment = async ({ id }: { id: string }) =>
    (await writeOfflinePaymentToZeffy(id, { store: offline, zeffy })).status !== "waiting";
  return (run) => reconcileZeffyPayments({ ...deps, zeffy, runs, writeOfflinePayment }, run);
}
