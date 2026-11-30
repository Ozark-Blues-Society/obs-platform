// The nightly Zeffy reconciliation (backlog M-5, decision 0007; docs/spec/architecture.md, "Zeffy →
// Supabase"): a step of the daily job (lib/jobs/daily.ts) that heals missed webhooks. Each run:
//   1. processes the webhook's stored events that are still waiting (a delivery whose processing
//      failed, or one whose after() never ran);
//   2. asks Zeffy for every payment created since the last run that finished, less two days of
//      overlap (three days back on the first run), but never more than 30 days back, and puts each
//      through the same rules as the webhook (lib/zeffy/payments.ts). A payment is applied once
//      whatever path it takes, so the overlap costs nothing; check and cash payments that A-1 wrote
//      to Zeffy carry the id Zeffy returned, so they aren't counted twice either;
//   3. counts the check and cash payments still "not in Zeffy yet" (A-1) and, once A-1 provides
//      its writer, tries each again;
//   4. deletes webhook events processed more than 30 days ago (Zeffy retries for 3 days, so their
//      ids aren't needed after that, and they hold the buyers' details), and those received more
//      than 30 days ago whose tries ran out, and runs older than 90 days.
// It stops starting work at its deadline; a run that didn't get through every payment isn't
// recorded as finished, so the next run asks for the same window again. A payment that fails every
// time holds the runs up for 30 days at most: then it's older than any run asks for, and the runs
// finish without it (the error says from when).
//
// Errors name payments and events by id, never by email.
import { parseMembershipPayment } from "./membership";
import {
  processZeffyEvents,
  recordMembershipPayment,
  type EventDeps,
  type PaymentSource,
} from "./payments";
import type { ListOptions, PaymentFilters } from "./client";
import type { MembershipLevel } from "@/sanity/schemas/options";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far before the last finished run each run starts asking: missed webhooks of two days. */
export const RECONCILIATION_OVERLAP_MS = 2 * DAY_MS;
/** With no finished run yet: the day the daily job covers, plus the overlap. */
export const FIRST_RUN_WINDOW_MS = 3 * DAY_MS;
/**
 * The furthest back a run asks, however long ago the last finished run was: long enough for the
 * daily job to have been off a while (a paused site), short enough that a payment failing every
 * time stops holding up the runs after a month.
 */
export const MAX_WINDOW_MS = 30 * DAY_MS;
/** Pages of 100 payments a run reads at most; a small society's three days fit in one. */
export const MAX_PAGES = 5;
/** Waiting webhook events a run processes at most. */
export const EVENTS_PER_RUN = 25;
/** Processed webhook events, and those whose tries ran out, are kept this long. */
export const EVENT_RETENTION_MS = 30 * DAY_MS;
/** Runs are kept this long. */
export const RUN_RETENTION_MS = 90 * DAY_MS;

/** A check or cash payment that A-1 recorded and Zeffy hasn't accepted yet (payments.in_zeffy). */
export interface OfflinePayment {
  id: string;
  kind: "check" | "cash";
  profileId: string | null;
  level: MembershipLevel | null;
  amountCents: number;
  /** ISO 8601. */
  paidAt: string;
}

/** The reconciliation's own records. lib/zeffy/reconciliation-store.ts keeps them in Supabase. */
export interface ReconciliationStore {
  /** When the last run that went through all its payments started; null before the first. */
  lastFinishedRun(): Promise<Date | null>;
  startRun(startedAt: Date, createdFrom: Date): Promise<number>;
  finishRun(id: number, paymentsSeen: number): Promise<void>;
  /** The check and cash payments flagged "not in Zeffy yet". */
  notInZeffy(): Promise<OfflinePayment[]>;
  /**
   * Deletes webhook events processed before `events`, and those received before it whose tries ran
   * out (never processed), and runs started before `runs`.
   */
  prune(before: { events: Date; runs: Date }): Promise<void>;
}

/** Zeffy's side: the client (lib/zeffy/client.ts), which needs ZEFFY_API_KEY. */
export interface PaymentLister extends PaymentSource {
  listPaymentRecords(filters?: PaymentFilters, options?: ListOptions): Promise<unknown[]>;
}

export interface ReconciliationDeps extends EventDeps {
  zeffy: PaymentLister;
  runs: ReconciliationStore;
  /**
   * Writes a check or cash payment to Zeffy and records the id Zeffy returns; false when Zeffy
   * refuses it again. A-1 (the members screen) provides it; until then the payments only wait.
   */
  writeOfflinePayment?: (payment: OfflinePayment) => Promise<boolean>;
}

export interface ReconciliationCounts {
  /** The earliest creation time asked for (ISO 8601). */
  createdFrom: string;
  /** Every payment Zeffy listed was gone through; the next run starts after this one. */
  complete: boolean;
  /** The webhook's waiting events. */
  events: { processed: number; failed: number };
  payments: {
    /** Listed by Zeffy and gone through, membership payments or not. */
    seen: number;
    applied: number;
    flagged: number;
    /** Not membership payments, not paid, or recorded before. */
    unchanged: number;
    /** Not readable by the rules (logged): trying again wouldn't help. */
    unreadable: number;
    /** Failed this time (the database, the welcome email): the next run tries again. */
    failed: number;
    /** Listed but not reached before the deadline: the next run asks for them again. */
    deferred: number;
  };
  /** Check and cash payments "not in Zeffy yet" (A-1). */
  notInZeffy: { written: number; waiting: number };
}

export type ReconciliationSummary = ReconciliationCounts & {
  /** The members whose profile changed. */
  changedProfiles: string[];
  /** What went wrong, for the logs: ids, never addresses. */
  errors: string[];
};

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The client's ZeffyPageLimitError, told by its name: the client is server-only, and the end-to-end
 * tests run this file in plain Node.
 */
const isPageLimit = (error: unknown): error is Error & { pages: number } =>
  error instanceof Error && error.name === "ZeffyPageLimitError";

/** Runs the reconciliation once, as of `now`, starting nothing after `deadline`. Never throws. */
export async function reconcileZeffyPayments(
  deps: ReconciliationDeps,
  { now, deadline }: { now: Date; deadline: number },
): Promise<ReconciliationSummary> {
  const { clock = Date.now } = deps;
  const changed = new Set<string>();
  const summary: ReconciliationSummary = {
    createdFrom: new Date(now.getTime() - FIRST_RUN_WINDOW_MS).toISOString(),
    complete: false,
    events: { processed: 0, failed: 0 },
    payments: {
      seen: 0,
      applied: 0,
      flagged: 0,
      unchanged: 0,
      unreadable: 0,
      failed: 0,
      deferred: 0,
    },
    notInZeffy: { written: 0, waiting: 0 },
    changedProfiles: [],
    errors: [],
  };

  // 1. The webhook's waiting events.
  const events = await processZeffyEvents(deps, { limit: EVENTS_PER_RUN, deadline });
  summary.events = { processed: events.processed, failed: events.failed };
  events.changedProfiles.forEach((id) => changed.add(id));
  summary.errors.push(...events.errors);
  // A member it makes gets no Zeffy contact upsert (Z-4), unlike the webhook's: the run has seconds
  // to spare at most, and Zeffy's checkout filed the contact under the buyer's address already.

  // 2. The payments since the last finished run, with the overlap, within the furthest back.
  try {
    const last = await deps.runs.lastFinishedRun();
    const fromLast =
      last === null
        ? now.getTime() - FIRST_RUN_WINDOW_MS
        : Math.min(last.getTime(), now.getTime()) - RECONCILIATION_OVERLAP_MS;
    const furthestBack = now.getTime() - MAX_WINDOW_MS;
    const createdFrom = new Date(Math.max(fromLast, furthestBack));
    if (last !== null && fromLast < furthestBack) {
      // No run has finished for four weeks (a payment that fails every time, more payments than a
      // run gets through, or the daily job was off): what was created before this isn't asked for
      // again, so a person may have to look in Zeffy.
      summary.errors.push(
        `The last finished Zeffy reconciliation started ${last.toISOString()}: payments created before ${createdFrom.toISOString()} aren't asked for again`,
      );
    }
    summary.createdFrom = createdFrom.toISOString();
    const runId = await deps.runs.startRun(now, createdFrom);
    const records = await deps.zeffy.listPaymentRecords(
      { created: { gte: createdFrom } },
      { maxPages: MAX_PAGES },
    );

    const seen = new Set<string>();
    for (const [index, record] of records.entries()) {
      if (clock() > deadline) {
        summary.payments.deferred = records.length - index;
        break;
      }
      summary.payments.seen += 1;
      const parsed = parseMembershipPayment(record);
      if (!parsed.ok) {
        // Not one the rules can read: count it, say so, and go on with the others.
        summary.payments.unreadable += 1;
        summary.errors.push(
          `Zeffy payment ${parsed.id ?? "(no id)"} can't be read (${parsed.problem})`,
        );
        continue;
      }
      if (seen.has(parsed.payment.id)) {
        summary.payments.unchanged += 1;
        continue;
      }
      seen.add(parsed.payment.id);
      try {
        const result = await recordMembershipPayment(parsed.payment, deps, {
          onChange: (id) => changed.add(id),
        });
        if (result.outcome === "applied") summary.payments.applied += 1;
        else if (result.outcome === "flagged") summary.payments.flagged += 1;
        else summary.payments.unchanged += 1;
      } catch (error) {
        summary.payments.failed += 1;
        summary.errors.push(`Zeffy payment ${parsed.payment.id}: ${describeError(error)}`);
      }
    }
    // A payment that failed, or one the deadline left, is tried again by the next run only if this
    // one isn't recorded as finished: Zeffy's list goes back to the last finished run.
    if (summary.payments.deferred === 0 && summary.payments.failed === 0) {
      await deps.runs.finishRun(runId, summary.payments.seen);
      summary.complete = true;
    }
  } catch (error) {
    summary.errors.push(
      isPageLimit(error)
        ? `Zeffy listed more payments than a run reads (${error.pages} pages): the next run asks again`
        : `Reconciling the Zeffy payments failed: ${describeError(error)}`,
    );
  }

  // 3. Check and cash payments not in Zeffy yet (A-1).
  try {
    const waiting = await deps.runs.notInZeffy();
    for (const payment of waiting) {
      if (!deps.writeOfflinePayment || clock() > deadline) {
        summary.notInZeffy.waiting += 1;
        continue;
      }
      try {
        if (await deps.writeOfflinePayment(payment)) summary.notInZeffy.written += 1;
        else summary.notInZeffy.waiting += 1;
      } catch (error) {
        summary.notInZeffy.waiting += 1;
        summary.errors.push(
          `Writing payment ${payment.id} to Zeffy failed: ${describeError(error)}`,
        );
      }
    }
  } catch (error) {
    summary.errors.push(`Finding the payments not in Zeffy yet failed: ${describeError(error)}`);
  }

  // 4. What isn't needed any more.
  try {
    await deps.runs.prune({
      events: new Date(now.getTime() - EVENT_RETENTION_MS),
      runs: new Date(now.getTime() - RUN_RETENTION_MS),
    });
  } catch (error) {
    summary.errors.push(`Deleting old Zeffy events and runs failed: ${describeError(error)}`);
  }

  summary.changedProfiles = [...changed];
  return summary;
}
