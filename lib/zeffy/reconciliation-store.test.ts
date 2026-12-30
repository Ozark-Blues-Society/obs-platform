// @vitest-environment node
// The requests the reconciliation's store makes to Supabase's Data API, with a stand-in for fetch.
// supabase/tests/zeffy_reconciliations_test.sql tests the table.
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { MAX_EVENT_ATTEMPTS } from "./payments";
import { createReconciliationStore } from "./reconciliation-store";

function storeAnswering(...answers: [number, unknown][]) {
  const queue = [...answers];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const [status, body] = queue.shift() ?? [500, { message: "no answer queued" }];
    return status === 204 ? new Response(null, { status }) : Response.json(body, { status });
  });
  const client = createClient("http://127.0.0.1:54321", "test-service-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch },
  });
  const requests = () =>
    fetch.mock.calls.map(([url, init]) => ({
      url: new URL(String(url)),
      method: init?.method,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));
  return { store: createReconciliationStore(client), requests };
}

describe("createReconciliationStore", () => {
  it("finds when the last finished run started", async () => {
    const { store, requests } = storeAnswering(
      [200, { started_at: "2026-11-28T13:00:00+00:00" }],
      [200, null],
    );
    expect(await store.lastFinishedRun()).toEqual(new Date("2026-11-28T13:00:00Z"));
    expect(await store.lastFinishedRun()).toBeNull();
    const [sent] = requests();
    expect(sent.url.pathname).toBe("/rest/v1/zeffy_reconciliations");
    expect(sent.url.searchParams.get("finished_at")).toBe("not.is.null");
    expect(sent.url.searchParams.get("order")).toBe("started_at.desc");
    expect(sent.url.searchParams.get("limit")).toBe("1");
  });

  it("records a run's start and its end", async () => {
    const { store, requests } = storeAnswering([201, { id: 41 }], [204, null]);
    expect(
      await store.startRun(new Date("2026-11-29T13:00:00Z"), new Date("2026-11-26T13:00:00Z")),
    ).toBe(41);
    await store.finishRun(41, 7);
    const [start, finish] = requests();
    expect(start).toMatchObject({
      method: "POST",
      body: { started_at: "2026-11-29T13:00:00.000Z", created_from: "2026-11-26T13:00:00.000Z" },
    });
    expect(finish.method).toBe("PATCH");
    expect(finish.url.searchParams.get("id")).toBe("eq.41");
    expect(finish.body).toEqual({ finished_at: expect.any(String), payments_seen: 7 });
  });

  it("lists the check and cash payments not in Zeffy yet, oldest first", async () => {
    const { store, requests } = storeAnswering([
      200,
      [
        {
          id: "pay-1",
          kind: "cash",
          profile_id: "profile-1",
          level: "artist",
          amount_cents: 5000,
          paid_at: "2026-11-20T18:00:00+00:00",
        },
      ],
    ]);
    expect(await store.notInZeffy()).toEqual([
      {
        id: "pay-1",
        kind: "cash",
        profileId: "profile-1",
        level: "artist",
        amountCents: 5000,
        paidAt: "2026-11-20T18:00:00+00:00",
      },
    ]);
    const [sent] = requests();
    expect(sent.url.pathname).toBe("/rest/v1/payments");
    expect(sent.url.searchParams.get("kind")).toBe("in.(check,cash)");
    expect(sent.url.searchParams.get("in_zeffy")).toBe("eq.false");
    expect(sent.url.searchParams.get("order")).toBe("paid_at.asc");
  });

  it("lists the auto-renewals to read again through zeffy_renewals_to_check", async () => {
    const { store, requests } = storeAnswering(
      [200, [{ payment_id: "pay-7", zeffy_payment_id: "zeffy-7", profile_id: "profile-7" }]],
      [200, [{ payment_id: "pay-8", zeffy_payment_id: null, profile_id: "profile-8" }]],
    );
    const now = new Date("2026-11-29T13:00:00Z");
    const until = new Date("2027-01-03T13:00:00Z");
    expect(await store.renewalsToCheck(now, until, 20)).toEqual([
      { paymentId: "pay-7", zeffyPaymentId: "zeffy-7", profileId: "profile-7" },
    ]);
    const [sent] = requests();
    expect(sent.url.pathname).toBe("/rest/v1/rpc/zeffy_renewals_to_check");
    expect(sent.body).toEqual({
      p_now: "2026-11-29T13:00:00.000Z",
      p_until: "2027-01-03T13:00:00.000Z",
      p_limit: 20,
    });
    await expect(store.renewalsToCheck(now, until, 20)).rejects.toThrow(
      "zeffy_renewals_to_check returned a row without its payment",
    );
  });

  it("records when a payment was read again for its renewal", async () => {
    const { store, requests } = storeAnswering([204, null], [400, { message: "bad" }]);
    await store.renewalChecked("pay-7", new Date("2026-11-29T13:00:00Z"));
    const [sent] = requests();
    expect(sent.method).toBe("PATCH");
    expect(sent.url.pathname).toBe("/rest/v1/payments");
    expect(sent.url.searchParams.get("id")).toBe("eq.pay-7");
    expect(sent.body).toEqual({ renewal_checked_at: "2026-11-29T13:00:00.000Z" });
    await expect(store.renewalChecked("pay-8", new Date())).rejects.toThrow(
      "Recording that payment pay-8 was read again: bad",
    );
  });

  it("deletes processed events, dead ones and runs older than it's told", async () => {
    const { store, requests } = storeAnswering([204, null], [204, null], [204, null]);
    await store.prune({
      events: new Date("2026-10-30T13:00:00Z"),
      runs: new Date("2026-08-31T13:00:00Z"),
    });
    const [events, dead, runs] = requests();
    expect(events.method).toBe("DELETE");
    expect(events.url.pathname).toBe("/rest/v1/zeffy_events");
    // Processed events: a waiting one has no processed_at, so lt never matches it.
    expect(events.url.searchParams.get("processed_at")).toBe("lt.2026-10-30T13:00:00.000Z");
    // Events never processed whose tries ran out: claim_zeffy_events never takes them again.
    expect(dead.method).toBe("DELETE");
    expect(dead.url.pathname).toBe("/rest/v1/zeffy_events");
    expect(dead.url.searchParams.get("processed_at")).toBe("is.null");
    expect(dead.url.searchParams.get("attempts")).toBe(`gte.${MAX_EVENT_ATTEMPTS}`);
    expect(dead.url.searchParams.get("received_at")).toBe("lt.2026-10-30T13:00:00.000Z");
    expect(runs.url.pathname).toBe("/rest/v1/zeffy_reconciliations");
    expect(runs.url.searchParams.get("started_at")).toBe("lt.2026-08-31T13:00:00.000Z");
  });

  it("says which request failed, with Supabase's code", async () => {
    const { store } = storeAnswering([500, { code: "42501", message: "permission denied" }]);
    await expect(store.notInZeffy()).rejects.toThrow(
      "Finding the payments not in Zeffy yet: 42501 permission denied",
    );
  });
});
