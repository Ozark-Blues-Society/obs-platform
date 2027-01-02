// @vitest-environment node
// The requests the stores make to Supabase (the Data API and the Auth admin API), with a stand-in
// for fetch. supabase/tests/payments_test.sql tests the functions they call, and
// e2e/zeffy-webhook.spec.ts runs them against the local stack.
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { recurringMembershipPayment } from "./fixtures";
import { parseMembershipPayment, type MembershipPayment } from "./membership";
import { createPaymentStore, createSignInLinks, createZeffyEventStore } from "./payment-store";
import { AddressRefusedError } from "./payments";

const details = (
  parseMembershipPayment(recurringMembershipPayment) as { payment: MembershipPayment }
).payment;

/** Stores whose Supabase answers each request in turn with [status, body]. */
function storesAnswering(...answers: [number, unknown][]) {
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
      headers: new Headers(init?.headers),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));
  return {
    payments: createPaymentStore(client),
    events: createZeffyEventStore(client),
    signInLink: createSignInLinks(client, "https://example.org"),
    requests,
  };
}

describe("createPaymentStore", () => {
  it("looks the level up by campaign and rate", async () => {
    const { payments, requests } = storesAnswering([200, { level: "artist" }], [200, null]);
    expect(await payments.levelFor("campaign-1", "rate-2")).toBe("artist");
    expect(await payments.levelFor("campaign-1", "rate-9")).toBeNull();
    const [sent] = requests();
    expect(sent.url.pathname).toBe("/rest/v1/zeffy_level_mappings");
    expect(sent.url.searchParams.get("campaign_id")).toBe("eq.campaign-1");
    expect(sent.url.searchParams.get("rate_id")).toBe("eq.rate-2");
  });

  it("finds members by email through members_with_email, keeping expires_at as sent", async () => {
    const { payments, requests } = storesAnswering([
      200,
      [{ id: "p1", expires_at: "2027-03-14T15:00:00.123456+00:00", joined_at: null }],
    ]);
    expect(await payments.membersWithEmail("Jesse.Carter@Example.com")).toEqual([
      { id: "p1", expiresAt: "2027-03-14T15:00:00.123456+00:00" },
    ]);
    expect(requests()[0]).toMatchObject({
      method: "POST",
      body: { p_email: "Jesse.Carter@Example.com" },
    });
    expect(requests()[0].url.pathname).toBe("/rest/v1/rpc/members_with_email");
  });

  it("finds the members who signed in with an address before through members_with_former_email", async () => {
    const { payments, requests } = storesAnswering(
      [
        200,
        [
          {
            id: "p1",
            expires_at: "2027-03-14T15:00:00.123456+00:00",
            email: "jesse.new@example.com",
          },
          { id: "p2", expires_at: null, email: "casey.new@example.com" },
        ],
      ],
      [200, [{ id: "p3", expires_at: null, email: null }]],
      [400, { code: "22P02", message: "invalid input syntax" }],
    );
    expect(await payments.membersWithFormerEmail("Jesse.Carter@Example.com")).toEqual([
      { id: "p1", expiresAt: "2027-03-14T15:00:00.123456+00:00", email: "jesse.new@example.com" },
      { id: "p2", expiresAt: null, email: "casey.new@example.com" },
    ]);
    expect(requests()[0]).toMatchObject({
      method: "POST",
      body: { p_email: "Jesse.Carter@Example.com" },
    });
    expect(requests()[0].url.pathname).toBe("/rest/v1/rpc/members_with_former_email");
    // The welcome email may go to the address a row gives, so a row without one is an error.
    await expect(payments.membersWithFormerEmail("x@example.com")).rejects.toThrow(
      "members_with_former_email returned no id or email",
    );
    await expect(payments.membersWithFormerEmail("x@example.com")).rejects.toThrow(
      "members_with_former_email: 22P02 invalid input syntax",
    );
  });

  it("makes a new member's account, confirmed, with nothing from the buyer but the address", async () => {
    const { payments, requests } = storesAnswering(
      [200, { id: "new-user", email: "jesse.carter@example.com" }],
      [422, { code: 422, error_code: "email_exists", msg: "already registered" }],
    );
    expect(await payments.createMember("jesse.carter@example.com")).toBe("new-user");
    expect(await payments.createMember("jesse.carter@example.com")).toBeNull();
    const [sent] = requests();
    expect(sent.url.pathname).toBe("/auth/v1/admin/users");
    expect(sent.body).toEqual({ email: "jesse.carter@example.com", email_confirm: true });
  });

  it("uses the account another run made at the same moment, which Auth answers with a 500", async () => {
    const { payments, requests } = storesAnswering(
      [
        500,
        { code: 500, error_code: "unexpected_failure", msg: "Database error creating new user" },
      ],
      [200, [{ id: "other-run", expires_at: null, joined_at: null }]],
      [
        500,
        { code: 500, error_code: "unexpected_failure", msg: "Database error creating new user" },
      ],
      [200, []],
    );
    expect(await payments.createMember("jesse.carter@example.com")).toBeNull();
    await expect(payments.createMember("jesse.carter@example.com")).rejects.toThrow(
      "Making the new member's account",
    );
    const [, reread] = requests();
    expect(reread.url.pathname).toBe("/rest/v1/rpc/members_with_email");
    expect(reread.body).toEqual({ p_email: "jesse.carter@example.com" });
    expect(requests()).toHaveLength(4);
  });

  it("says Supabase Auth refused an address it won't make an account for, without the address", async () => {
    const refused = (error_code: string, msg: string): [number, unknown] => [
      400,
      { code: 400, error_code, msg },
    ];
    const { payments, requests } = storesAnswering(
      refused("validation_failed", "Unable to validate email address: invalid format"),
      [200, []],
      refused("email_address_invalid", 'Email address "jose@example.com." is invalid'),
      [200, []],
      // An account made another way (an import, say) has the address after all: that one is used.
      refused("validation_failed", "Unable to validate email address: invalid format"),
      [200, [{ id: "imported", expires_at: null, joined_at: null }]],
    );
    for (const code of ["validation_failed", "email_address_invalid"]) {
      const error = await payments.createMember("jose@example.com.").catch((caught) => caught);
      expect(error).toBeInstanceOf(AddressRefusedError);
      expect((error as Error).message).toBe(`Supabase Auth refused the buyer's address (${code})`);
    }
    expect(await payments.createMember("jose@example.com.")).toBeNull();
    expect(requests()[1].url.pathname).toBe("/rest/v1/rpc/members_with_email");
    expect(requests()).toHaveLength(6);
  });

  it("applies a payment through apply_zeffy_payment", async () => {
    const { payments, requests } = storesAnswering([
      200,
      [
        {
          outcome: "applied",
          payment_id: "row-1",
          expires_at: "2027-11-20T17:30:00+00:00",
          first_membership: true,
          welcome_due: true,
        },
      ],
    ]);
    const result = await payments.apply({
      zeffyPaymentId: details.id,
      profileId: "p1",
      expiresAtWas: null,
      periodEnd: new Date("2027-11-20T17:30:00Z"),
      level: "individual",
      autoRenew: true,
      amountCents: 3000,
      currency: "usd",
      paidAt: new Date("2026-11-20T17:30:00Z"),
      firstName: "Jesse",
      lastName: "Carter",
      details,
      reviewedBy: null,
    });
    expect(result).toEqual({
      outcome: "applied",
      paymentId: "row-1",
      expiresAt: "2027-11-20T17:30:00+00:00",
      welcomeDue: true,
    });
    expect(requests()[0].url.pathname).toBe("/rest/v1/rpc/apply_zeffy_payment");
    expect(requests()[0].body).toEqual({
      p_zeffy_payment_id: details.id,
      p_profile_id: "p1",
      p_expires_at_was: null,
      p_period_end: "2027-11-20T17:30:00.000Z",
      p_level: "individual",
      p_auto_renew: true,
      p_amount_cents: 3000,
      p_currency: "usd",
      p_paid_at: "2026-11-20T17:30:00.000Z",
      p_first_name: "Jesse",
      p_last_name: "Carter",
      p_zeffy_details: details,
      p_reviewed_by: null,
    });
  });

  it("passes on a flagged payment linked to the member's waiting check or cash payment", async () => {
    const { payments } = storesAnswering([
      200,
      [
        {
          outcome: "linked",
          payment_id: "check-row",
          expires_at: "2028-06-01T15:00:00+00:00",
          first_membership: false,
          welcome_due: false,
        },
      ],
    ]);
    const result = await payments.apply({
      zeffyPaymentId: details.id,
      profileId: "p1",
      expiresAtWas: "2028-06-01T15:00:00+00:00",
      periodEnd: new Date("2029-06-01T15:00:00Z"),
      level: "artist",
      autoRenew: false,
      amountCents: 5000,
      currency: "usd",
      paidAt: new Date("2026-11-29T18:00:00Z"),
      firstName: null,
      lastName: null,
      details,
      reviewedBy: "staff-1",
    });
    expect(result).toEqual({
      outcome: "linked",
      paymentId: "check-row",
      expiresAt: "2028-06-01T15:00:00+00:00",
      welcomeDue: false,
    });
  });

  it("flags a payment through flag_zeffy_payment", async () => {
    const { payments, requests } = storesAnswering([
      200,
      [{ outcome: "flagged", payment_id: "r" }],
    ]);
    expect(
      await payments.flag({
        zeffyPaymentId: details.id,
        reason: "unmapped_rate",
        profileId: null,
        level: null,
        amountCents: 3000,
        currency: "usd",
        paidAt: new Date("2026-11-20T17:30:00Z"),
        details,
      }),
    ).toBe("flagged");
    expect(requests()[0].url.pathname).toBe("/rest/v1/rpc/flag_zeffy_payment");
    expect(requests()[0].body).toMatchObject({ p_reason: "unmapped_rate", p_profile_id: null });
  });

  it("refuses an answer it doesn't know, rather than guess", async () => {
    const { payments } = storesAnswering([200, [{ outcome: "maybe" }]]);
    await expect(
      payments.flag({
        zeffyPaymentId: details.id,
        reason: "refunded",
        profileId: null,
        level: null,
        amountCents: 3000,
        currency: "usd",
        paidAt: new Date("2026-11-20T17:30:00Z"),
        details,
      }),
    ).rejects.toThrow("flag_zeffy_payment answered maybe");
  });

  it("follows a payment read again through follow_zeffy_renewal", async () => {
    const { payments, requests } = storesAnswering(
      [200, [{ outcome: "changed", profile_id: "profile-1" }]],
      [200, [{ outcome: "not_applied", profile_id: null }]],
      [200, [{ outcome: "later" }]],
      [400, { code: "22P02", message: "invalid input syntax" }],
    );
    const stopped = { ...details, status: "stopped" };
    expect(
      await payments.followRenewal({
        zeffyPaymentId: details.id,
        autoRenew: false,
        details: stopped,
      }),
    ).toEqual({ outcome: "changed", profileId: "profile-1" });
    expect(requests()[0].url.pathname).toBe("/rest/v1/rpc/follow_zeffy_renewal");
    expect(requests()[0].body).toEqual({
      p_zeffy_payment_id: details.id,
      p_auto_renew: false,
      p_zeffy_details: stopped,
    });
    expect(
      await payments.followRenewal({ zeffyPaymentId: "p2", autoRenew: true, details }),
    ).toEqual({ outcome: "not_applied", profileId: null });
    await expect(
      payments.followRenewal({ zeffyPaymentId: "p3", autoRenew: true, details }),
    ).rejects.toThrow("follow_zeffy_renewal answered later");
    await expect(
      payments.followRenewal({ zeffyPaymentId: "p4", autoRenew: true, details }),
    ).rejects.toThrow("follow_zeffy_renewal for payment p4: 22P02 invalid input syntax");
  });

  it("flags a recorded payment as deleted, once; one it never recorded isn't its business", async () => {
    const { payments, requests } = storesAnswering(
      [200, null],
      [200, { id: "row-1", review_reason: "deleted" }],
      [200, { id: "row-2", review_reason: null }],
      [204, null],
    );
    expect(await payments.flagDeleted("unknown")).toBe(false);
    expect(await payments.flagDeleted("already")).toBe(true);
    expect(await payments.flagDeleted("recorded")).toBe(true);
    const update = requests()[3];
    expect(update.method).toBe("PATCH");
    expect(update.url.searchParams.get("id")).toBe("eq.row-2");
    expect(update.body).toMatchObject({
      review_reason: "deleted",
      reviewed_at: null,
      reviewed_by: null,
      review_outcome: null,
    });
    expect(requests()).toHaveLength(4);
  });

  it("records an Artist's answer about the directory, and says where they stand now", async () => {
    const { payments, requests } = storesAnswering([200, true], [200, false], [200, null]);
    expect(await payments.recordDirectoryAnswer("payment-1", true)).toBe(true);
    // They opted back in on My Account since.
    expect(await payments.recordDirectoryAnswer("payment-1", true)).toBe(false);
    // Not an Artist's payment that was applied.
    expect(await payments.recordDirectoryAnswer("payment-2", false)).toBe(false);
    const [first, , third] = requests();
    expect(first.url.pathname).toBe("/rest/v1/rpc/record_artist_directory_answer");
    expect(first.body).toEqual({ p_zeffy_payment_id: "payment-1", p_opted_out: true });
    expect(third.body).toEqual({ p_zeffy_payment_id: "payment-2", p_opted_out: false });

    const failing = storesAnswering([500, { code: "42501", message: "permission denied" }]);
    await expect(failing.payments.recordDirectoryAnswer("payment-1", true)).rejects.toThrow(
      "record_artist_directory_answer for payment payment-1: 42501 permission denied",
    );
  });

  it("takes the welcome email with one update, only while it's due and nobody else holds it", async () => {
    const { payments, requests } = storesAnswering([200, [{ id: "row-1" }]], [200, []]);
    const at = new Date("2026-11-29T23:00:00Z");
    expect(await payments.claimWelcome("row-1", at, 120)).toBe(true);
    expect(await payments.claimWelcome("row-1", at, 120)).toBe(false);
    const [claim] = requests();
    expect(claim.method).toBe("PATCH");
    expect(claim.url.pathname).toBe("/rest/v1/payments");
    expect(claim.url.searchParams.get("id")).toBe("eq.row-1");
    expect(claim.url.searchParams.get("welcome_due")).toBe("eq.true");
    expect(claim.url.searchParams.get("or")).toBe(
      '(welcome_sent_at.is.null,welcome_sent_at.lt."2026-11-29T22:58:00.000Z")',
    );
    expect(claim.body).toEqual({ welcome_sent_at: "2026-11-29T23:00:00.000Z" });
  });

  it("gives back a welcome email it took, only if the claim is still its own", async () => {
    const { payments, requests } = storesAnswering([204, null]);
    await payments.releaseWelcome("row-1", new Date("2026-11-29T23:00:00Z"));
    const [release] = requests();
    expect(release.method).toBe("PATCH");
    expect(release.url.searchParams.get("id")).toBe("eq.row-1");
    expect(release.url.searchParams.get("welcome_due")).toBe("eq.true");
    expect(release.url.searchParams.get("welcome_sent_at")).toBe("eq.2026-11-29T23:00:00.000Z");
    expect(release.body).toEqual({ welcome_sent_at: null });
  });

  it("records that the welcome email went out", async () => {
    const { payments, requests } = storesAnswering([204, null]);
    await payments.welcomeSent("row-1", new Date("2026-11-29T23:00:00Z"));
    expect(requests()[0].body).toEqual({
      welcome_due: false,
      welcome_sent_at: "2026-11-29T23:00:00.000Z",
    });
  });

  it("says which request failed, with Supabase's code", async () => {
    const { payments } = storesAnswering([500, { code: "57014", message: "canceling statement" }]);
    await expect(payments.membersWithEmail("x@example.com")).rejects.toThrow(
      "members_with_email: 57014 canceling statement",
    );
  });
});

describe("createZeffyEventStore", () => {
  it("stores an event once, by its id", async () => {
    const { events, requests } = storesAnswering([201, [{ id: "e1" }]], [200, []]);
    expect(await events.save({ id: "e1", type: "payment.completed", payload: { id: "e1" } })).toBe(
      true,
    );
    expect(await events.save({ id: "e1", type: "payment.completed", payload: { id: "e1" } })).toBe(
      false,
    );
    const [sent] = requests();
    expect(sent.url.pathname).toBe("/rest/v1/zeffy_events");
    expect(sent.url.searchParams.get("on_conflict")).toBe("id");
    expect(sent.headers.get("prefer")).toContain("resolution=ignore-duplicates");
  });

  it("claims events through claim_zeffy_events", async () => {
    const { events, requests } = storesAnswering([
      200,
      [{ id: "e1", type: "payment.completed", payload: { id: "e1" }, attempts: 1 }],
    ]);
    expect(await events.claim(10, 120, 12)).toEqual([
      { id: "e1", type: "payment.completed", payload: { id: "e1" }, attempts: 1 },
    ]);
    expect(requests()[0].body).toEqual({ p_limit: 10, p_lease_seconds: 120, p_max_attempts: 12 });
  });

  it("finishes an event as processed, or lets it go for a retry", async () => {
    const { events, requests } = storesAnswering([204, null], [204, null], [204, null]);
    await events.finish("e1", {});
    await events.finish("e2", { error: "x".repeat(1200), retry: true });
    await events.finish("e3", { error: "can't be read", retry: false });
    const [done, retry, givenUp] = requests().map((request) => request.body);
    expect(done).toEqual({ lease_until: null, last_error: null, processed_at: expect.any(String) });
    expect(retry).toEqual({ lease_until: null, last_error: "x".repeat(1000) });
    expect(givenUp).toEqual({
      lease_until: null,
      last_error: "can't be read",
      processed_at: expect.any(String),
    });
  });
});

describe("createSignInLinks", () => {
  it("makes a one-time link to /auth/confirm that opens My Account", async () => {
    const { signInLink, requests } = storesAnswering([
      200,
      {
        id: "u1",
        email: "jesse.carter@example.com",
        action_link: "http://127.0.0.1:54321/auth/v1/verify?token=x",
        email_otp: "123456",
        hashed_token: "hash-1",
        redirect_to: "",
        verification_type: "magiclink",
      },
    ]);
    expect(await signInLink("jesse.carter@example.com")).toBe(
      "https://example.org/auth/confirm?token_hash=hash-1&type=email&next=%2Faccount",
    );
    expect(requests()[0].url.pathname).toBe("/auth/v1/admin/generate_link");
    expect(requests()[0].body).toMatchObject({
      type: "magiclink",
      email: "jesse.carter@example.com",
    });
  });
});
