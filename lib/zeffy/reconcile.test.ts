// @vitest-environment node
// The reconciliation's loop: the window it asks Zeffy for, what it does with each payment, what it
// records. The rules each payment goes through are lib/zeffy/payments.ts's, stood in for here and
// tested in lib/zeffy/payments.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZeffyPageLimitError } from "./client";
import { disputedMembershipPayment, recurringMembershipPayment, ticketPayment } from "./fixtures";
import type { EventRunSummary, PaymentResult } from "./payments";

const mocks = vi.hoisted(() => ({ record: vi.fn(), events: vi.fn() }));
vi.mock("./payments", async (original) => ({
  ...(await original<typeof import("./payments")>()),
  recordMembershipPayment: mocks.record,
  processZeffyEvents: mocks.events,
}));

const {
  EVENT_RETENTION_MS,
  EVENTS_PER_RUN,
  FIRST_RUN_WINDOW_MS,
  MAX_PAGES,
  MAX_WINDOW_MS,
  RECONCILIATION_OVERLAP_MS,
  RUN_RETENTION_MS,
  reconcileZeffyPayments,
} = await import("./reconcile");
type ReconciliationDeps = import("./reconcile").ReconciliationDeps;
type OfflinePayment = import("./reconcile").OfflinePayment;

const NOW = new Date("2026-11-29T13:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const NO_EVENTS: EventRunSummary = { processed: 0, failed: 0, changedProfiles: [], errors: [] };

function setup(
  records: unknown[],
  { last = null as Date | null, clock = () => NOW.getTime() } = {},
) {
  const runs = {
    lastFinishedRun: vi.fn(async () => last),
    startRun: vi.fn(async () => 41),
    finishRun: vi.fn(async () => {}),
    notInZeffy: vi.fn(async (): Promise<OfflinePayment[]> => []),
    prune: vi.fn(async () => {}),
  };
  const zeffy = {
    listPaymentRecords: vi.fn(async () => records),
    getPaymentRecord: vi.fn(),
  };
  const deps: ReconciliationDeps = {
    store: {} as ReconciliationDeps["store"],
    events: {} as ReconciliationDeps["events"],
    sendWelcome: vi.fn(),
    zeffy,
    runs,
    clock,
  };
  return { deps, runs, zeffy };
}

const applied = (profileId: string): PaymentResult => ({
  outcome: "applied",
  profileId,
  expiresAt: "2027-11-29T13:00:00+00:00",
  created: false,
  welcomeSent: false,
});

beforeEach(() => {
  mocks.record.mockReset();
  mocks.events.mockReset();
  mocks.events.mockResolvedValue(NO_EVENTS);
});

describe("reconcileZeffyPayments", () => {
  it("on its first run asks for three days of payments, puts each through the rules and records the run", async () => {
    const { deps, runs, zeffy } = setup([
      recurringMembershipPayment,
      disputedMembershipPayment,
      ticketPayment,
    ]);
    mocks.record.mockImplementation(async (payment: { id: string }, _deps, options) => {
      if (payment.id === recurringMembershipPayment.id) {
        options.onChange("profile-jesse");
        return applied("profile-jesse");
      }
      if (payment.id === disputedMembershipPayment.id) {
        return { outcome: "flagged", reason: "dispute_lost", profileId: null };
      }
      return { outcome: "ignored", why: "not a membership" };
    });

    const summary = await reconcileZeffyPayments(deps, {
      now: NOW,
      deadline: NOW.getTime() + 5_000,
    });

    const createdFrom = new Date(NOW.getTime() - FIRST_RUN_WINDOW_MS);
    expect(FIRST_RUN_WINDOW_MS).toBe(3 * DAY);
    expect(runs.startRun).toHaveBeenCalledExactlyOnceWith(NOW, createdFrom);
    expect(zeffy.listPaymentRecords).toHaveBeenCalledExactlyOnceWith(
      { created: { gte: createdFrom } },
      { maxPages: MAX_PAGES },
    );
    expect(mocks.record).toHaveBeenCalledTimes(3);
    expect(mocks.record.mock.calls[0][0]).toMatchObject({ id: recurringMembershipPayment.id });
    // The payment as the rules read it: the buyer's address isn't passed on.
    expect(JSON.stringify(mocks.record.mock.calls[0][0])).not.toContain("Example Street");
    expect(runs.finishRun).toHaveBeenCalledExactlyOnceWith(41, 3);
    expect(summary).toEqual({
      createdFrom: createdFrom.toISOString(),
      complete: true,
      events: { processed: 0, failed: 0 },
      payments: {
        seen: 3,
        applied: 1,
        flagged: 1,
        unchanged: 1,
        unreadable: 0,
        failed: 0,
        deferred: 0,
      },
      notInZeffy: { written: 0, waiting: 0 },
      changedProfiles: ["profile-jesse"],
      errors: [],
    });
  });

  it("then asks from the last finished run, less two days", async () => {
    const last = new Date(NOW.getTime() - DAY);
    const { deps, runs } = setup([], { last });
    await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });
    expect(RECONCILIATION_OVERLAP_MS).toBe(2 * DAY);
    expect(runs.startRun).toHaveBeenCalledWith(NOW, new Date(last.getTime() - 2 * DAY));
  });

  it("asks from no more than 30 days back, says from when, and finishes the run", async () => {
    // No run has finished since October 20: a payment that failed every night, say.
    const { deps, runs, zeffy } = setup([], { last: new Date(NOW.getTime() - 40 * DAY) });
    const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

    const furthestBack = new Date(NOW.getTime() - 30 * DAY);
    expect(MAX_WINDOW_MS).toBe(30 * DAY);
    expect(runs.startRun).toHaveBeenCalledExactlyOnceWith(NOW, furthestBack);
    expect(zeffy.listPaymentRecords).toHaveBeenCalledExactlyOnceWith(
      { created: { gte: furthestBack } },
      { maxPages: MAX_PAGES },
    );
    expect(summary.createdFrom).toBe("2026-10-30T13:00:00.000Z");
    expect(summary.errors).toEqual([
      "The last finished Zeffy reconciliation started 2026-10-20T13:00:00.000Z: payments created before 2026-10-30T13:00:00.000Z aren't asked for again",
    ]);
    // Gone through, so the next run asks from this one again.
    expect(runs.finishRun).toHaveBeenCalledOnce();
    expect(summary.complete).toBe(true);
  });

  it("keeps the usual rule up to 30 days back", async () => {
    const edge = new Date(NOW.getTime() - 28 * DAY);
    const atEdge = setup([], { last: edge });
    const summary = await reconcileZeffyPayments(atEdge.deps, { now: NOW, deadline: Infinity });
    expect(atEdge.runs.startRun).toHaveBeenCalledWith(NOW, new Date(edge.getTime() - 2 * DAY));
    expect(summary.errors).toEqual([]);

    const beyond = setup([], { last: new Date(edge.getTime() - 1) });
    const cut = await reconcileZeffyPayments(beyond.deps, { now: NOW, deadline: Infinity });
    expect(beyond.runs.startRun).toHaveBeenCalledWith(NOW, new Date(NOW.getTime() - 30 * DAY));
    expect(cut.errors).toEqual([
      expect.stringMatching(/^The last finished Zeffy reconciliation started .*Z: payments/),
    ]);
  });

  it("never asks from later than now, whatever the last run says", async () => {
    const { deps, runs } = setup([], { last: new Date(NOW.getTime() + DAY) });
    await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });
    expect(runs.startRun).toHaveBeenCalledWith(NOW, new Date(NOW.getTime() - 2 * DAY));
  });

  it("first processes the webhook's waiting events, within the deadline", async () => {
    const { deps } = setup([recurringMembershipPayment]);
    mocks.events.mockResolvedValue({
      processed: 2,
      failed: 1,
      changedProfiles: ["profile-a"],
      errors: ["Zeffy event e3 (payment.updated): ZEFFY_API_KEY isn't set"],
    });
    mocks.record.mockImplementation(async (_payment, _deps, options) => {
      options.onChange("profile-a");
      options.onChange("profile-b");
      return applied("profile-b");
    });

    const deadline = NOW.getTime() + 5_000;
    const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline });

    expect(mocks.events).toHaveBeenCalledExactlyOnceWith(deps, {
      limit: EVENTS_PER_RUN,
      deadline,
    });
    expect(mocks.events.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.record.mock.invocationCallOrder[0],
    );
    expect(summary.events).toEqual({ processed: 2, failed: 1 });
    expect(summary.changedProfiles).toEqual(["profile-a", "profile-b"]);
    expect(summary.errors).toEqual(["Zeffy event e3 (payment.updated): ZEFFY_API_KEY isn't set"]);
  });

  it("puts a payment listed twice through the rules once", async () => {
    const { deps } = setup([recurringMembershipPayment, recurringMembershipPayment]);
    mocks.record.mockResolvedValue(applied("p"));
    const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });
    expect(mocks.record).toHaveBeenCalledOnce();
    expect(summary.payments).toMatchObject({ seen: 2, applied: 1, unchanged: 1 });
  });

  it("names a payment it can't read, without its values, and still finishes the run", async () => {
    const { amount, ...noAmount } = recurringMembershipPayment;
    void amount;
    const { deps, runs } = setup([noAmount, disputedMembershipPayment]);
    mocks.record.mockResolvedValue({ outcome: "flagged", reason: "dispute_lost", profileId: null });

    const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

    expect(summary.payments).toMatchObject({ seen: 2, flagged: 1, unreadable: 1, failed: 0 });
    expect(summary.errors).toEqual([
      expect.stringMatching(new RegExp(`^Zeffy payment ${noAmount.id} can't be read \\(amount`)),
    ]);
    expect(summary.errors[0]).not.toContain("@");
    expect(runs.finishRun).toHaveBeenCalledOnce();
    expect(summary.complete).toBe(true);
  });

  it("goes on after a payment that fails, but doesn't record the run as finished", async () => {
    const { deps, runs } = setup([recurringMembershipPayment, disputedMembershipPayment]);
    mocks.record
      .mockRejectedValueOnce(new Error("apply_zeffy_payment for payment x: 08006 connection lost"))
      .mockResolvedValueOnce({ outcome: "flagged", reason: "dispute_lost", profileId: null });

    const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

    expect(mocks.record).toHaveBeenCalledTimes(2);
    expect(summary.payments).toMatchObject({ seen: 2, flagged: 1, failed: 1 });
    expect(summary.errors).toEqual([
      `Zeffy payment ${recurringMembershipPayment.id}: apply_zeffy_payment for payment x: 08006 connection lost`,
    ]);
    expect(runs.finishRun).not.toHaveBeenCalled();
    expect(summary.complete).toBe(false);
  });

  it("starts no payment after the deadline, counts those it left, and leaves the run unfinished", async () => {
    let now = NOW.getTime();
    const { deps, runs } = setup(
      [recurringMembershipPayment, disputedMembershipPayment, ticketPayment],
      { clock: () => (now += 3_000) },
    );
    mocks.record.mockResolvedValue(applied("p"));

    const summary = await reconcileZeffyPayments(deps, {
      now: NOW,
      deadline: NOW.getTime() + 4_000,
    });

    expect(mocks.record).toHaveBeenCalledOnce();
    expect(summary.payments).toEqual({
      seen: 1,
      applied: 1,
      flagged: 0,
      unchanged: 0,
      unreadable: 0,
      failed: 0,
      deferred: 2,
    });
    expect(runs.finishRun).not.toHaveBeenCalled();
    expect(summary.complete).toBe(false);
  });

  it("says so when Zeffy lists more than a run reads, and still does the rest", async () => {
    const { deps, runs, zeffy } = setup([]);
    zeffy.listPaymentRecords.mockRejectedValue(new ZeffyPageLimitError("list payments", MAX_PAGES));

    const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

    expect(summary.errors).toEqual([
      "Zeffy listed more payments than a run reads (5 pages): the next run asks again",
    ]);
    expect(summary.complete).toBe(false);
    expect(runs.notInZeffy).toHaveBeenCalled();
    expect(runs.prune).toHaveBeenCalled();
  });

  it("never throws: a database or Zeffy failure ends up in the errors", async () => {
    const { deps, runs } = setup([]);
    runs.lastFinishedRun.mockRejectedValue(new Error("Reading the last reconciliation: 57014 x"));
    runs.notInZeffy.mockRejectedValue(new Error("boom"));
    runs.prune.mockRejectedValue(new Error("Deleting old Zeffy events: 42501 denied"));

    const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

    expect(summary.errors).toEqual([
      "Reconciling the Zeffy payments failed: Reading the last reconciliation: 57014 x",
      "Finding the payments not in Zeffy yet failed: boom",
      "Deleting old Zeffy events and runs failed: Deleting old Zeffy events: 42501 denied",
    ]);
  });

  it("counts the check and cash payments not in Zeffy yet, which wait for A-1's writer", async () => {
    const waiting: OfflinePayment[] = [1, 2].map((n) => ({
      id: `payment-${n}`,
      kind: "check",
      profileId: `profile-${n}`,
      level: "band",
      amountCents: 5000,
      paidAt: "2026-11-20T18:00:00+00:00",
    }));
    const { deps, runs } = setup([]);
    runs.notInZeffy.mockResolvedValue(waiting);

    expect(
      (await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity })).notInZeffy,
    ).toEqual({ written: 0, waiting: 2 });

    const writeOfflinePayment = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error("Zeffy refused to record an offline payment (HTTP 403)"));
    const summary = await reconcileZeffyPayments(
      { ...deps, writeOfflinePayment },
      { now: NOW, deadline: Infinity },
    );
    expect(writeOfflinePayment).toHaveBeenCalledTimes(2);
    expect(summary.notInZeffy).toEqual({ written: 1, waiting: 1 });
    expect(summary.errors).toEqual([
      "Writing payment payment-2 to Zeffy failed: Zeffy refused to record an offline payment (HTTP 403)",
    ]);
  });

  it("deletes webhook events processed over 30 days ago and runs over 90 days old", async () => {
    const { deps, runs } = setup([]);
    await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });
    expect(EVENT_RETENTION_MS).toBe(30 * DAY);
    expect(RUN_RETENTION_MS).toBe(90 * DAY);
    expect(runs.prune).toHaveBeenCalledExactlyOnceWith({
      events: new Date(NOW.getTime() - 30 * DAY),
      runs: new Date(NOW.getTime() - 90 * DAY),
    });
  });
});
