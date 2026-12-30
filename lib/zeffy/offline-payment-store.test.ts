// @vitest-environment node
// The requests the check and cash payments' store makes to Supabase's Data API, with a stand-in for
// fetch. supabase/tests/offline_payments_test.sql tests the functions it calls.
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { createOfflinePaymentStore } from "./offline-payment-store";

/** A store whose Supabase answers each request in turn with [status, body]. */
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
  return { store: createOfflinePaymentStore(client), requests };
}

describe("claimWrite", () => {
  it("takes the write in one update: check or cash, not in Zeffy, no claim within the lease", async () => {
    const { store, requests } = storeAnswering([200, [{ id: "payment-1" }]], [200, []]);
    const at = new Date("2026-11-30T13:00:00Z");
    expect(await store.claimWrite("payment-1", at, 120)).toBe(true);
    expect(await store.claimWrite("payment-1", at, 120)).toBe(false);
    const [claim] = requests();
    expect(claim.method).toBe("PATCH");
    expect(claim.url.pathname).toBe("/rest/v1/payments");
    expect(claim.url.searchParams.get("id")).toBe("eq.payment-1");
    expect(claim.url.searchParams.get("kind")).toBe("in.(check,cash)");
    expect(claim.url.searchParams.get("in_zeffy")).toBe("eq.false");
    expect(claim.url.searchParams.get("or")).toBe(
      '(zeffy_write_claimed_at.is.null,zeffy_write_claimed_at.lt."2026-11-30T12:58:00.000Z")',
    );
    expect(claim.body).toEqual({ zeffy_write_claimed_at: "2026-11-30T13:00:00.000Z" });
  });

  it("throws when the database fails, naming the payment", async () => {
    const { store } = storeAnswering([500, { code: "XX000", message: "the database is down" }]);
    await expect(store.claimWrite("payment-1", new Date(), 120)).rejects.toThrow(
      "Taking the Zeffy write of payment payment-1: XX000 the database is down",
    );
  });
});

describe("handRecordedOnReview", () => {
  it("looks for the member's open flag for a rate or an address on a manual payment that changed no membership", async () => {
    const { store, requests } = storeAnswering([200, [{ id: "flag-1" }]], [200, []]);
    expect(await store.handRecordedOnReview("member-1", "artist")).toBe(true);
    expect(await store.handRecordedOnReview("member-1", "artist")).toBe(false);
    const [look] = requests();
    expect(look.method).toBe("GET");
    expect(look.url.pathname).toBe("/rest/v1/payments");
    expect(Object.fromEntries(look.url.searchParams)).toEqual({
      select: "id",
      profile_id: "eq.member-1",
      kind: "eq.zeffy",
      period_end: "is.null",
      review_reason: "in.(unmapped_rate,unmatched)",
      reviewed_at: "is.null",
      "zeffy_details->>type": "eq.manual",
      // At the check's level, or a rate not mapped to any level yet.
      or: "(level.is.null,level.eq.artist)",
      limit: "1",
    });
  });

  it("throws when the database fails, naming the profile", async () => {
    const { store } = storeAnswering([500, { code: "XX000", message: "the database is down" }]);
    await expect(store.handRecordedOnReview("member-1", "artist")).rejects.toThrow(
      "Reading the review list for profile member-1: XX000 the database is down",
    );
  });
});
