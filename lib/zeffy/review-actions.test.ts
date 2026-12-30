// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recurringMembershipPayment } from "./fixtures";
import { parseMembershipPayment, type MembershipPayment } from "./membership";
import type {
  ApplyPayment,
  FlagPayment,
  FollowRenewal,
  PaymentDeps,
  PaymentResult,
  PaymentStore,
  RecordOptions,
} from "./payments";
import {
  REVIEW_MESSAGES,
  welcomeFailedMessage,
  type AddMappingState,
  type ReviewState,
} from "./review-state";
import { artistAnswering } from "./webhook-fixtures";

const STAFF_ID = "00000000-0000-4000-8100-000000000001";
const PAYMENT_ID = "6f1f8d0e-3c1a-4c55-9d0b-2a4f6c7e8a90";
const FLAGGED_AT = "2026-11-29T23:41:07.123456+00:00";
const MEMBER_ID = "00000000-0000-4000-8100-000000000099";
/** A member who signed in with the buyer's address before, and the flag's member as the list reads it. */
const FORMER_ID = "00000000-0000-4000-8100-000000000098";
const FORMER = { first_name: "Pat", last_name: "Doe", email: "pat.new@example.com" };

const details = (() => {
  const parsed = parseMembershipPayment({
    ...recurringMembershipPayment,
    items: [{ ...recurringMembershipPayment.items[0], rate_id: "rate-new", rate_title: "Artist" }],
  });
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.payment;
})();

// Stand-ins for the session, the signed-in member's Supabase client, the payment rules and the
// MailerLite sync. Every database call is recorded in `calls`.
const { db } = vi.hoisted(() => ({
  db: {
    signedIn: true,
    roles: ["admin"] as string[],
    /** What the conditional update of payments returns. */
    closed: { data: null as unknown, error: null as { code: string; message: string } | null },
    /** The payment as a read finds it. */
    payment: null as Record<string, unknown> | null,
    insertError: null as { code: string; message: string } | null,
    /** The level a read of the mapping finds. */
    mapped: null as Record<string, unknown> | null,
    /** What an update or delete of a mapping returns. */
    mappingChange: {
      data: null as unknown,
      error: null as { code: string; message: string } | null,
    },
    welcomeFails: false,
    record: (async () => ({ outcome: "ignored", why: "not paid" })) as (
      payment: unknown,
      deps: PaymentDeps,
      options: RecordOptions,
    ) => Promise<unknown>,
    /** The payment store the services give the rules. */
    store: {} as object,
    /** Zeffy's client: null while ZEFFY_API_KEY isn't set, as locally and in CI. */
    zeffy: null as { getPaymentRecord(id: string): Promise<unknown> } | null,
    calls: [] as unknown[][],
  },
}));

vi.mock("next/cache", () => ({ refresh: () => db.calls.push(["refresh"]) }));
vi.mock("next/server", () => ({
  after: (task: () => unknown) => {
    db.calls.push(["after"]);
    return task();
  },
}));
vi.mock("@/lib/auth/user", () => ({
  requireUser: async (returnTo: string) => {
    if (!db.signedIn) throw new Error(`redirect /sign-in?next=${encodeURIComponent(returnTo)}`);
    return { id: STAFF_ID, email: "avery.collins@example.com" };
  },
  getRoles: async () => db.roles,
}));
vi.mock("@/lib/mailerlite/on-change", () => ({
  syncMembersToMailerLite: async (ids: string[]) => db.calls.push(["sync", ids]),
}));
vi.mock("./contacts", () => ({
  upsertZeffyContact: async (member: unknown) => db.calls.push(["contact", member]),
}));
vi.mock("./run-events", () => ({
  zeffyEventDeps: () => ({
    store: db.store,
    zeffy: db.zeffy,
    sendWelcome: async (email: unknown) => {
      db.calls.push(["welcome", email]);
      if (db.welcomeFails) throw new Error("Resend is down");
    },
  }),
}));
vi.mock("./payments", () => ({
  recordMembershipPayment: (...args: [unknown, PaymentDeps, RecordOptions]) => db.record(...args),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      let op = "select";
      const result = () => {
        if (table === "payments") {
          return op === "update" ? db.closed : { data: db.payment, error: null };
        }
        if (op === "insert") return { data: null, error: db.insertError };
        if (op === "select") return { data: db.mapped, error: null };
        return db.mappingChange;
      };
      const builder = {
        select: (columns: string) => (db.calls.push([table, "select", columns]), builder),
        update: (values: object) => {
          op = "update";
          db.calls.push([table, "update", values]);
          return builder;
        },
        insert: (values: object) => {
          op = "insert";
          db.calls.push([table, "insert", values]);
          return builder;
        },
        delete: () => {
          op = "delete";
          db.calls.push([table, "delete"]);
          return builder;
        },
        eq: (column: string, value: unknown) => (
          db.calls.push([table, "eq", column, value]),
          builder
        ),
        is: (column: string, value: unknown) => (
          db.calls.push([table, "is", column, value]),
          builder
        ),
        maybeSingle: async () => result(),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return builder;
    },
  }),
}));

const { addLevelMapping, reviewPayment, updateLevelMapping } = await import("./review-actions");

const IDLE: ReviewState = { status: "idle" };

function formOf(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

const press = (intent: string, extra: Record<string, string> = {}) =>
  reviewPayment(IDLE, formOf({ paymentId: PAYMENT_ID, flaggedAt: FLAGGED_AT, intent, ...extra }));

const changes = () =>
  db.calls.filter((call) => ["update", "insert", "delete"].includes(call[1] as string));

const openFlag = (changes: Record<string, unknown> = {}) => ({
  review_reason: "unmapped_rate",
  flagged_at: FLAGGED_AT,
  reviewed_at: null,
  zeffy_details: details,
  ...changes,
});

const APPLIED: PaymentResult = {
  outcome: "applied",
  profileId: MEMBER_ID,
  expiresAt: "2027-11-15T15:30:00+00:00",
  created: true,
  welcomeSent: true,
};

/** The payment rules answer `result`, after telling the caller the member changed. */
function recording(result: PaymentResult) {
  return vi.fn(async (_payment: unknown, deps: PaymentDeps, options: RecordOptions) => {
    if (result.outcome === "applied") {
      if (result.created) {
        options.onCreated?.({
          profileId: MEMBER_ID,
          email: "Jesse.Carter@Example.com",
          firstName: "Jesse",
          lastName: "Carter",
        });
      }
      options.onChange?.(MEMBER_ID);
      if (result.welcomeSent) {
        await deps.sendWelcome({
          zeffyPaymentId: details.id,
          email: "jesse.carter@example.com",
          firstName: "Jesse",
          level: "artist",
          expiresAt: "2027-11-15T15:30:00+00:00",
          autoRenew: true,
          optedOut: false,
        });
      }
    }
    return result;
  });
}

/** The store the stand-in rules get: flagging a payment deleted in Zeffy is all they use of it. */
function storeStandIn(flagDeleted = true) {
  return {
    name: "the service role's store",
    flagDeleted: async (zeffyPaymentId: string) => {
      db.calls.push(["flagDeleted", zeffyPaymentId]);
      return flagDeleted;
    },
  };
}

/**
 * The real payment rules (lib/zeffy/payments.ts), with a store that has the buyer as the one
 * member and the rate mapped at Artist. `writes` records what the rules ask the database to change.
 */
async function realRules() {
  const actual = await vi.importActual<typeof import("./payments")>("./payments");
  const writes: unknown[][] = [];
  const store: PaymentStore = {
    levelFor: async () => "artist",
    membersWithEmail: async () => [{ id: MEMBER_ID, expiresAt: null }],
    membersWithFormerEmail: async () => [],
    createMember: async () => null,
    apply: async (payment: ApplyPayment) => {
      writes.push(["apply", payment]);
      return {
        outcome: "applied",
        paymentId: "payment-row-1",
        expiresAt: "2027-11-15T15:30:00+00:00",
        welcomeDue: true,
      };
    },
    flag: async (payment: FlagPayment) => {
      writes.push(["flag", payment]);
      return "flagged";
    },
    followRenewal: async (payment: FollowRenewal) => {
      writes.push(["followRenewal", payment]);
      return { outcome: "not_applied", profileId: null };
    },
    flagDeleted: async () => true,
    recordDirectoryAnswer: async (zeffyPaymentId: string, optedOut: boolean) => {
      writes.push(["recordDirectoryAnswer", zeffyPaymentId, optedOut]);
      return optedOut;
    },
    claimWelcome: async () => true,
    releaseWelcome: async () => {},
    welcomeSent: async () => {},
  };
  db.store = store;
  db.record = vi.fn((payment: unknown, deps: PaymentDeps, options: RecordOptions) =>
    actual.recordMembershipPayment(payment as MembershipPayment, deps, options),
  );
  return { writes };
}

/** The welcome emails sent. */
const welcomes = () => db.calls.filter((call) => call[0] === "welcome").map((call) => call[1]);

beforeEach(() => {
  db.signedIn = true;
  db.roles = ["admin"];
  db.closed = { data: null, error: null };
  db.payment = openFlag();
  db.insertError = null;
  db.mapped = null;
  db.mappingChange = { data: null, error: null };
  db.welcomeFails = false;
  db.record = recording(APPLIED);
  db.store = storeStandIn();
  db.zeffy = null;
  db.calls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("reviewPayment", () => {
  it("sends a visitor to sign in", async () => {
    db.signedIn = false;
    await expect(press("resolve")).rejects.toThrow("redirect /sign-in?next=%2Fadmin%2Fpayments");
  });

  it("refuses a request the list never sends", async () => {
    expect(
      await reviewPayment(
        IDLE,
        formOf({ paymentId: "1", flaggedAt: FLAGGED_AT, intent: "resolve" }),
      ),
    ).toEqual({
      status: "error",
      message: REVIEW_MESSAGES.unavailable,
    });
    expect(await press("refund")).toEqual({
      status: "error",
      message: REVIEW_MESSAGES.unavailable,
    });
    expect(db.calls).toEqual([]);
  });

  it("is for administrators and membership managers only", async () => {
    db.roles = ["moderator", "editor"];
    for (const intent of ["resolve", "dismiss", "process", "map"]) {
      expect(await press(intent, { level: "artist" })).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.notStaff,
      });
    }
    expect(db.calls).toEqual([]);
  });

  it("lets only administrators add a rate to the mapping", async () => {
    db.roles = ["membership_manager"];
    expect(await press("map", { level: "artist" })).toEqual({
      status: "error",
      message: REVIEW_MESSAGES.notAdmin,
    });
    expect(changes()).toEqual([]);
  });

  describe("closing a flag", () => {
    it("closes only the flag the list showed, as the staff member", async () => {
      db.roles = ["membership_manager"];
      db.closed = { data: { amount_cents: 4500, currency: "usd" }, error: null };
      expect(await press("resolve")).toEqual({
        status: "done",
        message: "Marked resolved: the $45.00 payment is off the list.",
      });
      const [update, ...filters] = db.calls.filter((call) => call[0] === "payments");
      expect(update).toEqual([
        "payments",
        "update",
        { reviewed_at: expect.any(String), reviewed_by: STAFF_ID, review_outcome: "resolved" },
      ]);
      expect(filters).toEqual([
        ["payments", "eq", "id", PAYMENT_ID],
        ["payments", "eq", "flagged_at", FLAGGED_AT],
        ["payments", "is", "reviewed_at", null],
        ["payments", "select", "amount_cents, currency"],
      ]);
      expect(db.calls.at(-1)).toEqual(["refresh"]);
    });

    it("dismisses", async () => {
      db.closed = { data: { amount_cents: 3000, currency: "usd" }, error: null };
      expect(await press("dismiss")).toEqual({
        status: "done",
        message: "Dismissed: the $30.00 payment is off the list.",
      });
      expect(changes()[0][2]).toMatchObject({ review_outcome: "dismissed" });
    });

    it("says why nothing was closed", async () => {
      db.payment = null;
      expect(await press("resolve")).toEqual({ status: "error", message: REVIEW_MESSAGES.gone });
      db.payment = openFlag({ flagged_at: "2026-11-30T01:00:00.5+00:00" });
      expect(await press("resolve")).toEqual({ status: "error", message: REVIEW_MESSAGES.changed });
      db.payment = openFlag({ reviewed_at: "2026-11-30T01:00:00+00:00" });
      expect(await press("dismiss")).toEqual({ status: "error", message: REVIEW_MESSAGES.closed });
    });

    it("takes a refusal from the database as a lost role", async () => {
      db.closed = { data: null, error: { code: "42501", message: "row-level security" } };
      expect(await press("resolve")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.notStaff,
      });
    });

    it("says to try again when the database fails", async () => {
      db.closed = { data: null, error: { code: "08006", message: "connection failure" } };
      expect(await press("resolve")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.unavailable,
      });
      expect(db.calls.at(-1)).toEqual(["refresh"]);
    });
  });

  describe("processing a payment again", () => {
    it("puts its stored details through the payment rules as the staff member, without Zeffy's key", async () => {
      const record = recording(APPLIED);
      db.record = record;
      expect(await press("process")).toEqual({
        status: "done",
        message:
          "Applied Jesse Carter's payment. The membership runs until November 15, 2027. The website made an account for their email address and emailed them a welcome with a sign-in link.",
      });
      expect(record).toHaveBeenCalledWith(
        details,
        expect.objectContaining({ store: db.store }),
        expect.objectContaining({ reviewedBy: STAFF_ID, current: false, renewalStopped: false }),
      );
      // After the answer, the member's MailerLite groups follow, and the new member's Zeffy contact
      // gets their name, under the address as Zeffy has it.
      expect(db.calls).toContainEqual(["sync", [MEMBER_ID]]);
      expect(db.calls).toContainEqual([
        "contact",
        {
          profileId: MEMBER_ID,
          email: "Jesse.Carter@Example.com",
          firstName: "Jesse",
          lastName: "Carter",
          phone: null,
        },
      ]);
      expect(changes()).toEqual([]);
    });

    it("processes an unmatched payment again too", async () => {
      db.payment = openFlag({ review_reason: "unmatched" });
      db.record = recording({ outcome: "already_flagged", reason: "unmatched", profileId: null });
      expect(await press("process")).toEqual({
        status: "error",
        message: "It still can't be applied (no single member to match), so it stays on the list.",
      });
      expect(db.calls).not.toContainEqual(["after"]);
    });

    it("applies an unmatched payment to the member its flag names: the buyer paid with their former address", async () => {
      const record = recording({ ...APPLIED, created: false, welcomeSent: false });
      db.record = record;
      db.payment = openFlag({
        review_reason: "unmatched",
        profile_id: MEMBER_ID,
        member: { first_name: "Jesse", last_name: "Carter", email: "jesse.new@example.com" },
      });
      // The answer names the member it went to, as the card does: Zeffy's buyer may be someone
      // else.
      expect(await press("process")).toEqual({
        status: "done",
        message:
          "Applied Jesse Carter's payment to the membership of Jesse Carter (jesse.new@example.com). The membership runs until November 15, 2027.",
      });
      expect(db.calls).toContainEqual([
        "payments",
        "select",
        "review_reason, flagged_at, reviewed_at, zeffy_details, profile_id, member:profiles!payments_profile_id_fkey(first_name, last_name, email)",
      ]);
      expect(record).toHaveBeenCalledWith(
        details,
        expect.anything(),
        expect.objectContaining({ reviewedBy: STAFF_ID, formerAddressOf: MEMBER_ID }),
      );

      // Any other flag's member just had the buyer's address when it was flagged: the rules decide
      // again, on Process again and on adding the rate alike.
      for (const [intent, flag] of [
        ["process", { review_reason: "unmapped_rate", profile_id: MEMBER_ID, member: FORMER }],
        ["map", { review_reason: "unmapped_rate", profile_id: MEMBER_ID, member: FORMER }],
        ["process", { review_reason: "unmatched", profile_id: null, member: null }],
      ] as const) {
        record.mockClear();
        db.payment = openFlag(flag);
        const answer = await press(intent, { level: "artist" });
        expect(record, `${intent} on ${JSON.stringify(flag)}`).toHaveBeenCalledWith(
          details,
          expect.anything(),
          expect.objectContaining({ formerAddressOf: null }),
        );
        // Only Apply to this member names the member in its answer.
        expect(answer, `${intent} on ${JSON.stringify(flag)}`).toMatchObject({
          message: expect.not.stringContaining("to the membership of"),
        });
      }
    });

    it("applies nothing to anyone once another member signs in with the address the flag's member had", async () => {
      // Through the real rules: the flag names a member who signed in with the buyer's address
      // before (FORMER_ID), and another member (MEMBER_ID) signs in with it now.
      const { writes } = await realRules();
      db.payment = openFlag({ review_reason: "unmatched", profile_id: FORMER_ID, member: FORMER });
      const refusal = {
        status: "error",
        message:
          "Jesse Carter's payment wasn't applied: another member signs in with the email address it was paid with now, so it may be theirs. It stays on the list. Ask the website's technical contact.",
      };
      expect(await press("process")).toEqual(refusal);
      expect(db.record).toHaveBeenCalledWith(
        details,
        expect.anything(),
        expect.objectContaining({ formerAddressOf: FORMER_ID }),
      );
      // Nothing applied, flagged or followed, no account, no email, the flag left open as it is.
      expect(writes).toEqual([]);
      expect(welcomes()).toEqual([]);
      expect(changes()).toEqual([]);
      expect(db.calls).not.toContainEqual(["after"]);

      // The same where ZEFFY_API_KEY is set: Zeffy's copy goes through the same rules.
      db.zeffy = {
        getPaymentRecord: async (id) => {
          db.calls.push(["zeffy", id]);
          return {
            ...recurringMembershipPayment,
            items: [
              { ...recurringMembershipPayment.items[0], rate_id: "rate-new", rate_title: "Artist" },
            ],
          };
        },
      };
      expect(await press("process")).toEqual(refusal);
      expect(db.calls).toContainEqual(["zeffy", details.id]);
      expect(writes).toEqual([]);
    });

    it("says where a former address's member signs in when only their welcome email failed", async () => {
      // A first membership applied to the member a flag names goes to the address they sign in
      // with now, not the one the buyer paid with.
      const { writes } = await realRules();
      Object.assign(db.store, {
        membersWithEmail: async () => [],
        membersWithFormerEmail: async () => [
          { id: FORMER_ID, expiresAt: null, email: FORMER.email },
        ],
      });
      db.welcomeFails = true;
      db.payment = openFlag({ review_reason: "unmatched", profile_id: FORMER_ID, member: FORMER });
      expect(await press("process")).toEqual({
        status: "done",
        message: welcomeFailedMessage("pat.new@example.com"),
      });
      expect(writes).toEqual([
        ["apply", expect.objectContaining({ profileId: FORMER_ID, reviewedBy: STAFF_ID })],
      ]);
      expect(welcomes()).toEqual([expect.objectContaining({ email: "pat.new@example.com" })]);
    });

    it("leaves a flag alone that changed or closed meanwhile, or that it can't process", async () => {
      const record = recording(APPLIED);
      db.record = record;
      db.payment = openFlag({ flagged_at: "2026-11-30T01:00:00+00:00" });
      expect(await press("process")).toEqual({ status: "error", message: REVIEW_MESSAGES.changed });
      db.payment = openFlag({ reviewed_at: "2026-11-30T01:00:00+00:00" });
      expect(await press("process")).toEqual({ status: "error", message: REVIEW_MESSAGES.closed });
      db.payment = openFlag({ review_reason: null });
      expect(await press("process")).toEqual({ status: "error", message: REVIEW_MESSAGES.gone });
      db.payment = openFlag({ review_reason: "refunded" });
      expect(await press("process")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.unavailable,
      });
      db.payment = openFlag({ zeffy_details: { id: details.id } });
      expect(await press("process")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.unavailable,
      });
      expect(record).not.toHaveBeenCalled();
    });

    it("says the payment is applied when only its welcome email failed", async () => {
      db.welcomeFails = true;
      db.record = vi.fn(async (_payment: unknown, deps: PaymentDeps, options: RecordOptions) => {
        options.onChange?.(MEMBER_ID);
        // The rules throw what the sender threw.
        await deps.sendWelcome({
          zeffyPaymentId: details.id,
          email: "jesse.carter@example.com",
          firstName: null,
          level: "artist",
          expiresAt: "2027-11-15T15:30:00+00:00",
          autoRenew: false,
          optedOut: false,
        });
        return APPLIED;
      });
      expect(await press("process")).toEqual({
        status: "done",
        message: welcomeFailedMessage("jesse.carter@example.com"),
      });
      expect(db.calls).toContainEqual(["sync", [MEMBER_ID]]);
    });

    it("says to try again when processing fails", async () => {
      db.record = async () => {
        throw new Error("apply_zeffy_payment: 08006 connection failure");
      };
      expect(await press("process")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.unavailable,
      });
    });
  });

  describe("reading the payment from Zeffy again, where ZEFFY_API_KEY is set", () => {
    /** The stored payment as Zeffy's API sends it now, with `changes`. */
    const zeffyRecord = (changes: Record<string, unknown> = {}) => ({
      ...recurringMembershipPayment,
      items: [
        { ...recurringMembershipPayment.items[0], rate_id: "rate-new", rate_title: "Artist" },
      ],
      ...changes,
    });
    let answer: () => Promise<unknown>;

    beforeEach(() => {
      answer = async () => zeffyRecord();
      db.zeffy = {
        getPaymentRecord: async (id) => {
          db.calls.push(["zeffy", id]);
          return answer();
        },
      };
    });

    it("puts the payment as Zeffy has it now through the rules", async () => {
      const buyer = { ...recurringMembershipPayment.buyer, first_name: "Jess" };
      answer = async () => zeffyRecord({ buyer });
      const record = recording(APPLIED);
      db.record = record;
      expect(await press("process")).toMatchObject({
        status: "done",
        message: expect.stringMatching(/^Applied Jess Carter's payment\. /),
      });
      expect(db.calls).toContainEqual(["zeffy", details.id]);
      expect(record).toHaveBeenCalledWith(
        { ...details, buyer: { ...details.buyer, first_name: "Jess" } },
        expect.objectContaining({ store: db.store }),
        expect.objectContaining({ reviewedBy: STAFF_ID, current: true, renewalStopped: false }),
      );
    });

    it("doesn't apply a payment Zeffy shows as refunded: it's flagged as refunded instead", async () => {
      const { writes } = await realRules();
      answer = async () => zeffyRecord({ refund_status: "full" });
      expect(await press("process")).toEqual({
        status: "error",
        message: "It still can't be applied (refunded in full), so it stays on the list.",
      });
      expect(writes.map(([write]) => write)).toEqual(["flag", "followRenewal"]);
      expect(writes[0][1]).toMatchObject({
        reason: "refunded",
        details: { id: details.id, refund_status: "full" },
      });
      expect(welcomes()).toEqual([]);
    });

    it("doesn't apply a payment Zeffy says didn't go through", async () => {
      const { writes } = await realRules();
      answer = async () => zeffyRecord({ status: "failed" });
      expect(await press("process")).toEqual({
        status: "error",
        message:
          "Zeffy's details say it isn't a paid membership payment, so there's nothing to apply.",
      });
      expect(writes.map(([write]) => write)).toEqual(["followRenewal"]);
    });

    it("applies a payment Zeffy marked Stopped since (a renewal cancelled) as it was paid, without auto-renew", async () => {
      const { writes } = await realRules();
      answer = async () =>
        zeffyRecord({
          status: "Stopped",
          recurring: { ...recurringMembershipPayment.recurring, status: "Stopped" },
        });
      expect(await press("process")).toEqual({
        status: "done",
        message:
          "Applied Jesse Carter's payment. The membership runs until November 15, 2027. We emailed them a welcome with a sign-in link.",
      });
      expect(writes).toEqual([
        ["apply", expect.objectContaining({ details, autoRenew: false, reviewedBy: STAFF_ID })],
      ]);
      expect(welcomes()).toEqual([expect.objectContaining({ autoRenew: false })]);
    });

    it("goes by the answer about the Artist Directory in Zeffy's copy, a Stopped payment's too", async () => {
      const { questions } = artistAnswering("No, leave me out").items[0];
      const [item] = zeffyRecord().items;
      for (const status of ["succeeded", "Stopped"]) {
        const { writes } = await realRules();
        answer = async () => zeffyRecord({ status, items: [{ ...item, questions }] });
        expect((await press("process")).status).toBe("done");
        expect(writes).toEqual([
          ["apply", expect.objectContaining({ details })],
          ["recordDirectoryAnswer", details.id, true],
        ]);
        expect(welcomes().at(-1)).toMatchObject({ optedOut: true });
      }
    });

    it("still flags a Stopped payment that Zeffy shows as refunded too", async () => {
      const { writes } = await realRules();
      answer = async () => zeffyRecord({ status: "stopped", refund_status: "full" });
      expect((await press("process")).status).toBe("error");
      expect(writes.map(([write]) => write)).toEqual(["flag", "followRenewal"]);
      expect(writes[0][1]).toMatchObject({ reason: "refunded" });
    });

    it("flags a payment Zeffy no longer has as deleted, as the webhook does, and says so", async () => {
      answer = async () => null;
      expect(await press("process")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.deletedInZeffy,
      });
      expect(db.calls).toContainEqual(["flagDeleted", details.id]);
      expect(db.record).not.toHaveBeenCalled();
      expect(db.calls.at(-1)).toEqual(["refresh"]);
    });

    it("says the payment is gone when the site has no record of it either", async () => {
      answer = async () => null;
      db.store = storeStandIn(false);
      expect(await press("process")).toEqual({ status: "error", message: REVIEW_MESSAGES.gone });
    });

    it("changes nothing when Zeffy can't be read, and says to try again", async () => {
      answer = async () => {
        throw new Error("Zeffy refused to get a payment (HTTP 503)");
      };
      expect(await press("process")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.unavailable,
      });
      expect(db.record).not.toHaveBeenCalled();
      expect(changes()).toEqual([]);
      expect(console.error).toHaveBeenCalledWith(
        `Reading payment ${details.id} from Zeffy again failed:`,
        expect.objectContaining({ message: "Zeffy refused to get a payment (HTTP 503)" }),
      );
    });

    it("changes nothing when Zeffy's copy isn't a membership payment it can read, and logs no address", async () => {
      answer = async () => zeffyRecord({ amount: "35.00" });
      expect(await press("process")).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.unavailable,
      });
      expect(db.record).not.toHaveBeenCalled();
      const logged = vi.mocked(console.error).mock.calls.flat().map(String).join("\n");
      expect(logged).toContain(`Zeffy's copy of payment ${details.id} can't be read: amount`);
      expect(logged).not.toContain("jesse.carter");
    });

    it("doesn't ask Zeffy about a flag that changed or closed meanwhile", async () => {
      db.payment = openFlag({ reviewed_at: "2026-11-30T01:00:00+00:00" });
      expect(await press("process")).toEqual({ status: "error", message: REVIEW_MESSAGES.closed });
      expect(db.calls).not.toContainEqual(["zeffy", details.id]);
    });

    it("reads Zeffy before adding the rate, then applies Zeffy's copy", async () => {
      const record = recording(APPLIED);
      db.record = record;
      expect((await press("map", { level: "artist" })).status).toBe("done");
      const zeffyAt = db.calls.findIndex((call) => call[0] === "zeffy");
      const insertAt = db.calls.findIndex((call) => call[1] === "insert");
      expect(zeffyAt).toBeGreaterThanOrEqual(0);
      expect(zeffyAt).toBeLessThan(insertAt);
      expect(record).toHaveBeenCalledWith(
        details,
        expect.anything(),
        expect.objectContaining({ current: true }),
      );
    });

    it("doesn't add the rate when Zeffy can't be read, or its copy can't be read", async () => {
      for (const failing of [
        async () => {
          throw new Error("fetch failed");
        },
        async () => zeffyRecord({ items: "none" }),
      ]) {
        answer = failing;
        expect(await press("map", { level: "artist" })).toEqual({
          status: "error",
          message: REVIEW_MESSAGES.unavailable,
        });
      }
      expect(changes()).toEqual([]);
      expect(db.record).not.toHaveBeenCalled();
    });

    it("adds the rate, then flags a payment Zeffy no longer has as deleted", async () => {
      answer = async () => null;
      expect(await press("map", { level: "artist" })).toEqual({
        status: "error",
        message: `Added the “Artist” rate to the level mapping as Artist. ${REVIEW_MESSAGES.deletedInZeffy}`,
      });
      expect(changes()).toEqual([
        [
          "zeffy_level_mappings",
          "insert",
          { campaign_id: details.campaign_id, rate_id: "rate-new", level: "artist" },
        ],
      ]);
      expect(db.calls).toContainEqual(["flagDeleted", details.id]);
    });
  });

  describe("adding the rate to the mapping, then processing", () => {
    it("maps the payment's own rate at the chosen level, then applies the payment", async () => {
      expect(await press("map", { level: "individual" })).toEqual({
        status: "done",
        message: `Added the “Artist” rate to the level mapping as Individual. Applied Jesse Carter's payment. The membership runs until November 15, 2027. The website made an account for their email address and emailed them a welcome with a sign-in link.`,
      });
      expect(changes()).toEqual([
        [
          "zeffy_level_mappings",
          "insert",
          { campaign_id: details.campaign_id, rate_id: "rate-new", level: "individual" },
        ],
      ]);
    });

    it("needs a level", async () => {
      expect(await press("map", { level: "patron" })).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.levelMissing,
      });
      expect(changes()).toEqual([]);
    });

    it("maps only an unmapped rate's payment", async () => {
      db.payment = openFlag({ review_reason: "unmatched" });
      expect(await press("map", { level: "artist" })).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.unavailable,
      });
      expect(changes()).toEqual([]);
    });

    it("goes on when someone mapped the rate at the same level meanwhile", async () => {
      db.insertError = { code: "23505", message: "duplicate key" };
      db.mapped = { level: "artist" };
      expect((await press("map", { level: "artist" })).status).toBe("done");
      expect(db.record).toHaveBeenCalled();
    });

    it("stops when someone mapped the rate at another level meanwhile", async () => {
      db.insertError = { code: "23505", message: "duplicate key" };
      db.mapped = { level: "sponsor" };
      expect(await press("map", { level: "artist" })).toEqual({
        status: "error",
        message:
          "That rate is already in the level mapping, as Sponsor. If that's wrong, change it in the level mapping below, then select Process again.",
      });
      expect(db.record).not.toHaveBeenCalled();
    });

    it("takes a refusal from the database as a lost role", async () => {
      db.insertError = { code: "42501", message: "row-level security" };
      expect(await press("map", { level: "artist" })).toEqual({
        status: "error",
        message: REVIEW_MESSAGES.notAdmin,
      });
      expect(db.record).not.toHaveBeenCalled();
    });
  });
});

describe("addLevelMapping", () => {
  const add = (fields: Record<string, string>) =>
    addLevelMapping({ status: "idle" } satisfies AddMappingState, formOf(fields));
  const FIELDS = { campaignId: " campaign-1 ", rateId: "rate-1", level: "individual" };

  it("adds the rate, trimmed, as the administrator", async () => {
    expect(await add(FIELDS)).toEqual({
      status: "added",
      message: "Added rate rate-1 as Individual.",
    });
    expect(changes()).toEqual([
      [
        "zeffy_level_mappings",
        "insert",
        { campaign_id: "campaign-1", rate_id: "rate-1", level: "individual" },
      ],
    ]);
  });

  it("names the field to fix, and keeps what was typed", async () => {
    expect(await add({ ...FIELDS, campaignId: " " })).toEqual({
      status: "error",
      field: "campaignId",
      message: REVIEW_MESSAGES.campaignMissing,
      values: { ...FIELDS, campaignId: " " },
    });
    expect(await add({ ...FIELDS, rateId: "r".repeat(65) })).toMatchObject({
      field: "rateId",
      message: REVIEW_MESSAGES.rateMissing,
    });
    expect(await add({ ...FIELDS, level: "" })).toMatchObject({
      field: "level",
      message: REVIEW_MESSAGES.levelMissing,
    });
    expect(changes()).toEqual([]);
  });

  it("refuses anyone but an administrator", async () => {
    db.roles = ["membership_manager"];
    expect(await add(FIELDS)).toMatchObject({ field: null, message: REVIEW_MESSAGES.notAdmin });
    expect(changes()).toEqual([]);
  });

  it("says when the rate is already mapped", async () => {
    db.insertError = { code: "23505", message: "duplicate key" };
    expect(await add(FIELDS)).toMatchObject({
      field: null,
      message: REVIEW_MESSAGES.alreadyMapped,
    });
  });
});

describe("updateLevelMapping", () => {
  const update = (fields: Record<string, string>) =>
    updateLevelMapping(IDLE, formOf({ campaignId: "campaign-1", rateId: "rate-1", ...fields }));

  it("changes a rate's level", async () => {
    db.mappingChange = { data: { rate_id: "rate-1" }, error: null };
    expect(await update({ intent: "change", level: "sponsor" })).toEqual({
      status: "done",
      message:
        "Rate rate-1 now buys Sponsor memberships. Payments applied before keep their level.",
    });
    expect(db.calls.slice(0, 4)).toEqual([
      ["zeffy_level_mappings", "update", { level: "sponsor" }],
      ["zeffy_level_mappings", "eq", "campaign_id", "campaign-1"],
      ["zeffy_level_mappings", "eq", "rate_id", "rate-1"],
      ["zeffy_level_mappings", "select", "rate_id"],
    ]);
  });

  it("removes a rate", async () => {
    db.mappingChange = { data: { rate_id: "rate-1" }, error: null };
    expect(await update({ intent: "remove" })).toEqual({
      status: "done",
      message:
        "Removed rate rate-1 from the level mapping. Its next payments go to the review list.",
    });
    expect(changes()).toEqual([["zeffy_level_mappings", "delete"]]);
  });

  it("says when the rate was removed meanwhile", async () => {
    expect(await update({ intent: "remove" })).toEqual({
      status: "error",
      message: REVIEW_MESSAGES.mappingGone,
    });
  });

  it("refuses what the editor never sends, and anyone but an administrator", async () => {
    expect(await update({ intent: "rename" })).toMatchObject({
      message: REVIEW_MESSAGES.unavailable,
    });
    expect(await update({ intent: "remove", rateId: "" })).toMatchObject({
      message: REVIEW_MESSAGES.unavailable,
    });
    expect(await update({ intent: "change", level: "" })).toMatchObject({
      message: REVIEW_MESSAGES.levelMissing,
    });
    db.roles = ["membership_manager"];
    expect(await update({ intent: "remove" })).toMatchObject({ message: REVIEW_MESSAGES.notAdmin });
    expect(changes()).toEqual([]);
  });
});
