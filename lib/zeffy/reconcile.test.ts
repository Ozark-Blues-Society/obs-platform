// @vitest-environment node
// The reconciliation's loop: the window it asks Zeffy for, what it does with each payment, what it
// records. The rules each payment goes through are lib/zeffy/payments.ts's, stood in for here and
// tested in lib/zeffy/payments.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZeffyPageLimitError } from "./client";
import { disputedMembershipPayment, recurringMembershipPayment, ticketPayment } from "./fixtures";
import type { EventRunSummary, FollowedRenewal, FollowRenewal, PaymentResult } from "./payments";
import { artistAnswering } from "./webhook-fixtures";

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
  RENEWAL_WINDOW_MS,
  RENEWALS_PER_RUN,
  RUN_RETENTION_MS,
  reconcileZeffyPayments,
} = await import("./reconcile");
type ReconciliationDeps = import("./reconcile").ReconciliationDeps;
type OfflinePayment = import("./reconcile").OfflinePayment;
type RenewalToCheck = import("./reconcile").RenewalToCheck;

const NOW = new Date("2026-11-29T13:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const NO_EVENTS: EventRunSummary = { processed: 0, failed: 0, changedProfiles: [], errors: [] };

function setup(
  records: unknown[],
  {
    last = null as Date | null,
    clock = () => NOW.getTime(),
    renewals = [] as RenewalToCheck[],
  } = {},
) {
  const runs = {
    lastFinishedRun: vi.fn(async () => last),
    startRun: vi.fn(async () => 41),
    finishRun: vi.fn(async () => {}),
    renewalsToCheck: vi.fn(async (): Promise<RenewalToCheck[]> => renewals),
    renewalChecked: vi.fn(async () => {}),
    notInZeffy: vi.fn(async (): Promise<OfflinePayment[]> => []),
    prune: vi.fn(async () => {}),
  };
  const zeffy = {
    listPaymentRecords: vi.fn(async () => records),
    getPaymentRecord: vi.fn<(id: string) => Promise<unknown>>(async () => null),
  };
  // The store's part in the renewals (the rest of it is recordMembershipPayment's, stood in for).
  const store = {
    followRenewal: vi.fn<(payment: FollowRenewal) => Promise<FollowedRenewal>>(async () => ({
      outcome: "unchanged",
      profileId: "profile-x",
    })),
    flagDeleted: vi.fn(async () => true),
  };
  const deps: ReconciliationDeps = {
    store: store as unknown as ReconciliationDeps["store"],
    events: {} as ReconciliationDeps["events"],
    sendWelcome: vi.fn(),
    zeffy,
    runs,
    clock,
  };
  return { deps, runs, zeffy, store };
}

/** A member on auto-renew whose membership ends soon, by their latest payment. */
const renewal = (n: number): RenewalToCheck => ({
  paymentId: `payment-row-${n}`,
  zeffyPaymentId: `zeffy-payment-${n}`,
  profileId: `profile-${n}`,
});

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
    // Listed just now, so the rules may act on a payment applied before (auto-renew).
    expect(mocks.record.mock.calls[0][2]).toMatchObject({ current: true });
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
      renewals: { checked: 0, stopped: 0, failed: 0, deferred: 0 },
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
      level: "artist",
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

  describe("the auto-renewals coming up (op-0vy.54)", () => {
    const renewing = { ...recurringMembershipPayment, id: "zeffy-payment-1" };
    // Zeffy marks the payments of a renewal the member cancelled Stopped: the payment's status, or
    // its subscription's.
    const stopped = { ...recurringMembershipPayment, id: "zeffy-payment-2", status: "stopped" };
    const cancelled = {
      ...recurringMembershipPayment,
      id: "zeffy-payment-3",
      recurring: { ...recurringMembershipPayment.recurring!, status: "cancelled" },
    };
    const byId = (...payments: { id: string }[]) =>
      vi.fn(
        async (id: string): Promise<unknown> => payments.find((each) => each.id === id) ?? null,
      );

    it("reads again the latest payment of each member on auto-renew ending within 35 days, and their auto-renew follows it", async () => {
      const { deps, runs, zeffy, store } = setup([], {
        renewals: [renewal(1), renewal(2), renewal(3)],
      });
      zeffy.getPaymentRecord = byId(renewing, stopped, cancelled);
      store.followRenewal.mockImplementation(async (payment) =>
        payment.zeffyPaymentId === "zeffy-payment-1"
          ? { outcome: "unchanged", profileId: "profile-1" }
          : {
              outcome: "changed",
              profileId: payment.zeffyPaymentId.replace("zeffy-payment", "profile"),
            },
      );

      const summary = await reconcileZeffyPayments(deps, {
        now: NOW,
        deadline: NOW.getTime() + 5_000,
      });

      expect(RENEWAL_WINDOW_MS).toBe(35 * DAY);
      expect(RENEWALS_PER_RUN).toBe(20);
      expect(runs.renewalsToCheck).toHaveBeenCalledExactlyOnceWith(
        NOW,
        new Date(NOW.getTime() + 35 * DAY),
        RENEWALS_PER_RUN,
      );
      expect(zeffy.getPaymentRecord.mock.calls).toEqual([
        ["zeffy-payment-1"],
        ["zeffy-payment-2"],
        ["zeffy-payment-3"],
      ]);
      expect(store.followRenewal.mock.calls.map(([payment]) => payment)).toEqual([
        expect.objectContaining({ zeffyPaymentId: "zeffy-payment-1", autoRenew: true }),
        expect.objectContaining({ zeffyPaymentId: "zeffy-payment-2", autoRenew: false }),
        expect.objectContaining({ zeffyPaymentId: "zeffy-payment-3", autoRenew: false }),
      ]);
      // The payment as the rules read it: the buyer's address isn't kept.
      const kept = store.followRenewal.mock.calls[1][0];
      expect(kept.details.status).toBe("stopped");
      expect(JSON.stringify(kept.details)).not.toContain("Example Street");
      // Not through all the rules, which find the member by the buyer's email.
      expect(mocks.record).not.toHaveBeenCalled();
      expect(runs.renewalChecked.mock.calls).toEqual([
        ["payment-row-1", NOW],
        ["payment-row-2", NOW],
        ["payment-row-3", NOW],
      ]);
      expect(summary.renewals).toEqual({ checked: 3, stopped: 2, failed: 0, deferred: 0 });
      expect(summary.changedProfiles).toEqual(["profile-2", "profile-3"]);
      expect(summary.errors).toEqual([]);
      // After the payments' list and the check and cash payments; the run still finishes.
      expect(zeffy.listPaymentRecords.mock.invocationCallOrder[0]).toBeLessThan(
        runs.notInZeffy.mock.invocationCallOrder[0],
      );
      expect(runs.notInZeffy.mock.invocationCallOrder[0]).toBeLessThan(
        zeffy.getPaymentRecord.mock.invocationCallOrder[0],
      );
      expect(summary.complete).toBe(true);
    });

    it("keeps no answers with an Artist's payment, as the privacy policy says", async () => {
      const { deps, zeffy, store } = setup([], { renewals: [renewal(1)] });
      const { items } = artistAnswering("No, leave me out");
      const answered = { ...renewing, items, buyer_questions: items[0].questions };
      zeffy.getPaymentRecord = byId(answered);

      await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

      const kept = store.followRenewal.mock.calls.map(([payment]) => payment.details);
      expect(kept).toMatchObject([{ id: "zeffy-payment-1" }]);
      expect(JSON.stringify(kept)).not.toMatch(/question|leave me out/i);
    });

    it("starts none after the deadline: those it left aren't recorded as read, so they come first next run", async () => {
      let now = NOW.getTime();
      const { deps, runs, zeffy } = setup([], {
        renewals: [renewal(1), renewal(2), renewal(3)],
        clock: () => (now += 3_000),
      });
      zeffy.getPaymentRecord = byId({ ...renewing, id: "zeffy-payment-1" });

      const summary = await reconcileZeffyPayments(deps, {
        now: NOW,
        deadline: NOW.getTime() + 4_000,
      });

      expect(zeffy.getPaymentRecord).toHaveBeenCalledOnce();
      expect(runs.renewalChecked.mock.calls).toEqual([["payment-row-1", NOW]]);
      expect(summary.renewals).toEqual({ checked: 1, stopped: 0, failed: 0, deferred: 2 });
    });

    it("comes after the check and cash payments, so renewals can't take all of the run's time from them", async () => {
      let now = NOW.getTime();
      const { deps, runs, zeffy } = setup([], {
        renewals: [renewal(1), renewal(2)],
        clock: () => now,
      });
      runs.notInZeffy.mockResolvedValue([
        {
          id: "payment-9",
          kind: "check",
          profileId: "profile-9",
          level: "artist",
          amountCents: 5000,
          paidAt: "2026-11-20T18:00:00+00:00",
        },
      ]);
      // Writing a payment to Zeffy and reading one again each take a while.
      const writeOfflinePayment = vi.fn(async () => {
        now += 1_000;
        return true;
      });
      zeffy.getPaymentRecord = vi.fn(async (id: string): Promise<unknown> => {
        now += 3_000;
        return { ...renewing, id };
      });

      const summary = await reconcileZeffyPayments(
        { ...deps, writeOfflinePayment },
        { now: NOW, deadline: NOW.getTime() + 3_500 },
      );

      expect(writeOfflinePayment).toHaveBeenCalledOnce();
      expect(summary.notInZeffy).toEqual({ written: 1, waiting: 0 });
      // The renewal the deadline left keeps its place for the next run.
      expect(zeffy.getPaymentRecord).toHaveBeenCalledOnce();
      expect(runs.renewalChecked.mock.calls).toEqual([["payment-row-1", NOW]]);
      expect(summary.renewals).toEqual({ checked: 1, stopped: 0, failed: 0, deferred: 1 });
    });

    it("goes on after one it can't read, which isn't recorded as read either", async () => {
      const { deps, runs, zeffy, store } = setup([], {
        renewals: [renewal(1), renewal(2), renewal(3), renewal(4)],
      });
      const { amount, ...noAmount } = { ...recurringMembershipPayment, id: "zeffy-payment-2" };
      void amount;
      zeffy.getPaymentRecord = vi.fn(async (id: string): Promise<unknown> => {
        if (id === "zeffy-payment-1") throw new Error("Zeffy answered 500 (internal_error)");
        if (id === "zeffy-payment-2") return noAmount;
        return { ...stopped, id };
      });
      store.followRenewal.mockRejectedValueOnce(
        new Error("follow_zeffy_renewal for payment zeffy-payment-3: 08006 connection lost"),
      );

      const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

      expect(summary.renewals).toEqual({ checked: 1, stopped: 1, failed: 3, deferred: 0 });
      expect(runs.renewalChecked.mock.calls).toEqual([["payment-row-4", NOW]]);
      expect(summary.errors).toEqual([
        "Reading Zeffy payment zeffy-payment-1 again for its renewal failed: Zeffy answered 500 (internal_error)",
        expect.stringMatching(
          /^Reading Zeffy payment zeffy-payment-2 again for its renewal failed: it can't be read \(amount/,
        ),
        "Reading Zeffy payment zeffy-payment-3 again for its renewal failed: follow_zeffy_renewal for payment zeffy-payment-3: 08006 connection lost",
      ]);
      expect(summary.errors.join("\n")).not.toContain("@");
    });

    it("flags a payment Zeffy no longer has as deleted, as the webhook does, and records it as read", async () => {
      const { deps, runs, store } = setup([], { renewals: [renewal(1)] });

      const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

      expect(store.flagDeleted).toHaveBeenCalledExactlyOnceWith("zeffy-payment-1");
      expect(store.followRenewal).not.toHaveBeenCalled();
      expect(runs.renewalChecked).toHaveBeenCalledExactlyOnceWith("payment-row-1", NOW);
      expect(summary.renewals).toEqual({ checked: 1, stopped: 0, failed: 0, deferred: 0 });
    });

    it("says so when it can't find the renewals, and still does the rest", async () => {
      const { deps, runs } = setup([]);
      runs.renewalsToCheck.mockRejectedValue(new Error("zeffy_renewals_to_check: 57014 canceled"));

      const summary = await reconcileZeffyPayments(deps, { now: NOW, deadline: Infinity });

      expect(summary.errors).toEqual([
        "Finding the auto-renewals to check failed: zeffy_renewals_to_check: 57014 canceled",
      ]);
      expect(summary.complete).toBe(true);
      expect(runs.notInZeffy).toHaveBeenCalled();
      expect(runs.prune).toHaveBeenCalled();
    });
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
