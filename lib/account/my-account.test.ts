// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const MEMBER_ID = "00000000-0000-4000-8100-000000000036";

// A stand-in for Supabase: the session (getClaims), the caller's profile row, their latest
// membership payment, and their latest one that waits on the payment review list.
const db = vi.hoisted(() => ({
  configured: true,
  signedIn: true,
  profile: null as object | null,
  error: null as { code: string; message: string } | null,
  payment: null as object | null,
  paymentError: null as { code: string; message: string } | null,
  waiting: null as { paid_at: string } | null,
  waitingError: null as { code: string; message: string } | null,
  calls: [] as [string, ...unknown[]][],
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));

vi.mock("@/lib/supabase/config", () => ({
  readSupabaseConfig: () =>
    db.configured ? { url: "http://127.0.0.1:54321", publishableKey: "sb_publishable_x" } : null,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        db.signedIn
          ? { data: { claims: { sub: MEMBER_ID, email: "curtis.bell@example.com" } }, error: null }
          : { data: null, error: null },
    },
    from: (table: string) => {
      db.calls.push(["from", table]);
      // Which payments a query is after: the ones that changed a membership, or the ones that didn't.
      let waiting = false;
      const builder = {
        select: (columns: string) => {
          db.calls.push(["select", columns]);
          return builder;
        },
        eq: (column: string, value: unknown) => {
          db.calls.push(["eq", column, value]);
          return builder;
        },
        not: (column: string, operator: string, value: unknown) => {
          db.calls.push(["not", column, operator, value]);
          return builder;
        },
        is: (column: string, value: unknown) => {
          db.calls.push(["is", column, value]);
          if (column === "period_end") waiting = true;
          return builder;
        },
        in: (column: string, values: unknown) => {
          db.calls.push(["in", column, values]);
          return builder;
        },
        order: (column: string, options: unknown) => {
          db.calls.push(["order", column, options]);
          return builder;
        },
        limit: (count: number) => {
          db.calls.push(["limit", count]);
          return builder;
        },
        maybeSingle: async () => {
          if (table !== "payments") return { data: db.profile, error: db.error };
          return waiting
            ? { data: db.waiting, error: db.waitingError }
            : { data: db.payment, error: db.paymentError };
        },
      };
      return builder;
    },
  }),
}));

const { findMyMembership, getMyAccount } = await import("./my-account");

beforeEach(() => {
  Object.assign(db, {
    configured: true,
    signedIn: true,
    profile: null,
    error: null,
    payment: null,
    paymentError: null,
    waiting: null,
    waitingError: null,
    calls: [],
  });
});

const PAYMENT_QUERY = [
  ["from", "payments"],
  ["select", "kind, zeffy_type:zeffy_details->>type"],
  ["eq", "profile_id", MEMBER_ID],
  ["not", "period_end", "is", null],
  ["order", "paid_at", { ascending: false }],
  ["order", "created_at", { ascending: false }],
  ["limit", 1],
];

// Their own, whoever asks: the flags that mean they've paid, still open, with no membership changed.
const WAITING_QUERY = [
  ["from", "payments"],
  ["select", "paid_at"],
  ["eq", "profile_id", MEMBER_ID],
  ["eq", "kind", "zeffy"],
  ["is", "period_end", null],
  ["in", "review_reason", ["unmapped_rate", "unmatched"]],
  ["is", "reviewed_at", null],
  ["order", "paid_at", { ascending: false }],
  ["limit", 1],
];

describe("getMyAccount", () => {
  it("reads the signed-in member's own row, without the staff notes", async () => {
    db.profile = {
      email: "curtis.bell@example.com",
      first_name: "Curtis",
      last_name: "Bell",
      phone: "(479) 555-0136",
      level: "sponsor",
      expires_at: "2027-05-06T17:00:00+00:00",
      auto_renew: false,
      joined_at: "2024-05-06T17:00:00+00:00",
    };

    expect(await getMyAccount()).toEqual({
      email: "curtis.bell@example.com",
      firstName: "Curtis",
      lastName: "Bell",
      phone: "(479) 555-0136",
      level: "sponsor",
      expiresAt: "2027-05-06T17:00:00+00:00",
      autoRenew: false,
      joinedAt: "2024-05-06T17:00:00+00:00",
      paidOnline: false,
      paymentInReview: false,
    });
    expect(db.calls).toEqual([
      ["from", "profiles"],
      ["select", "email, first_name, last_name, phone, level, expires_at, auto_renew, joined_at"],
      ["eq", "id", MEMBER_ID],
      // Their own latest payment that changed the membership: staff may read everyone's.
      ...PAYMENT_QUERY,
      ...WAITING_QUERY,
    ]);
  });

  it("knows when the latest membership payment was made online on Zeffy", async () => {
    db.profile = { email: "curtis.bell@example.com", level: "artist", auto_renew: true };
    db.payment = { kind: "zeffy", zeffy_type: "online" };
    expect(await getMyAccount()).toMatchObject({ autoRenew: true, paidOnline: true });
  });

  it("doesn't count a check, cash or imported payment as paid online, nor one entered in Zeffy", async () => {
    db.profile = { email: "curtis.bell@example.com", level: "artist" };
    for (const payment of [
      { kind: "check", zeffy_type: null },
      { kind: "cash", zeffy_type: null },
      { kind: "import", zeffy_type: null },
      // Recorded by hand or imported in Zeffy's dashboard: a check or cash payment too.
      { kind: "zeffy", zeffy_type: "manual" },
      { kind: "zeffy", zeffy_type: "imported" },
      { kind: "zeffy", zeffy_type: null },
      // A check payment once Zeffy has it (A-1) keeps its kind.
      { kind: "check", zeffy_type: "manual" },
    ]) {
      db.payment = payment;
      expect(await getMyAccount(), JSON.stringify(payment)).toMatchObject({ paidOnline: false });
    }
  });

  it("throws when the payments can't be read", async () => {
    db.paymentError = { code: "42501", message: "permission denied for table payments" };
    await expect(getMyAccount()).rejects.toThrow(
      "Reading the member's payments failed: 42501 permission denied for table payments",
    );
  });

  it("has no membership before the first payment, and no blanks for empty fields", async () => {
    db.profile = {
      email: "new.member@example.com",
      first_name: " ",
      last_name: null,
      phone: "",
      level: null,
      expires_at: null,
      auto_renew: false,
      joined_at: null,
    };
    expect(await getMyAccount()).toEqual({
      email: "new.member@example.com",
      firstName: null,
      lastName: null,
      phone: null,
      level: null,
      expiresAt: null,
      autoRenew: false,
      joinedAt: null,
      paidOnline: false,
      paymentInReview: false,
    });
  });

  it("falls back to the session's address when there's no profile row", async () => {
    expect(await getMyAccount()).toMatchObject({
      email: "curtis.bell@example.com",
      level: null,
      expiresAt: null,
      autoRenew: false,
    });
  });

  it("ignores a level it doesn't know", async () => {
    db.profile = { email: "x@example.com", level: "family", expires_at: "2027-01-01T00:00:00Z" };
    expect(await getMyAccount()).toMatchObject({ level: null });
  });

  it("sends a visitor to sign in, back to My Account", async () => {
    db.signedIn = false;
    await expect(getMyAccount()).rejects.toThrow("NEXT_REDIRECT /sign-in?next=%2Faccount");
    expect(db.calls).toEqual([]);
  });

  it("throws when the profile can't be read", async () => {
    db.error = { code: "08006", message: "connection failure" };
    await expect(getMyAccount()).rejects.toThrow(
      "Reading the member's profile failed: 08006 connection failure",
    );
  });
});

describe.each([
  ["getMyAccount", () => getMyAccount()],
  ["findMyMembership", () => findMyMembership()],
])("a payment on the review list, from %s", (_, read) => {
  it("counts for the membership it may renew, and for someone who never had one", async () => {
    db.profile = { email: "curtis.bell@example.com", expires_at: "2026-12-01T18:00:00+00:00" };
    db.waiting = { paid_at: "2026-12-01T18:05:00+00:00" };
    expect(await read()).toMatchObject({ paymentInReview: true });
    // More than six months before the end: an earlier renewal's.
    db.waiting = { paid_at: "2026-05-31T18:00:00+00:00" };
    expect(await read()).toMatchObject({ paymentInReview: false });
    db.profile = { email: "new.member@example.com", expires_at: null };
    expect(await read()).toMatchObject({ paymentInReview: true });
  });

  it("throws when it can't be read", async () => {
    db.waitingError = { code: "42501", message: "permission denied for table payments" };
    await expect(read()).rejects.toThrow(
      "Reading the member's payments failed: 42501 permission denied for table payments",
    );
  });
});

describe("findMyMembership", () => {
  it("reads the signed-in member's own address and membership, and little else", async () => {
    db.profile = {
      email: "curtis.bell@example.com",
      level: "artist",
      expires_at: "2027-05-06T17:00:00+00:00",
      auto_renew: true,
    };
    expect(await findMyMembership()).toEqual({
      memberId: MEMBER_ID,
      email: "curtis.bell@example.com",
      level: "artist",
      expiresAt: "2027-05-06T17:00:00+00:00",
      autoRenew: true,
      paymentInReview: false,
    });
    expect(db.calls).toEqual([
      ["from", "profiles"],
      ["select", "email, level, expires_at, auto_renew"],
      ["eq", "id", MEMBER_ID],
      ...WAITING_QUERY,
    ]);
  });

  it("has no membership before the first payment, or without a profile row", async () => {
    expect(await findMyMembership()).toEqual({
      memberId: MEMBER_ID,
      email: "curtis.bell@example.com",
      level: null,
      expiresAt: null,
      autoRenew: false,
      paymentInReview: false,
    });
  });

  it("is null for a visitor, and without Supabase, and sends nobody to sign in", async () => {
    db.signedIn = false;
    expect(await findMyMembership()).toBeNull();
    db.configured = false;
    db.signedIn = true;
    expect(await findMyMembership()).toBeNull();
    expect(db.calls).toEqual([]);
  });

  it("throws when the profile can't be read", async () => {
    db.error = { code: "08006", message: "connection failure" };
    await expect(findMyMembership()).rejects.toThrow(
      "Reading the member's profile failed: 08006 connection failure",
    );
  });
});
