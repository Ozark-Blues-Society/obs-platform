// @vitest-environment node
// The members screen's Server Function for recording a check or cash payment (backlog A-1): who
// may call it, what it accepts, and what it records, with the database as a store in memory and
// Zeffy not connected (as locally and in CI). lib/zeffy/offline-payments.test.ts tests the
// recording and the Zeffy write themselves.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type {
  OfflineMember,
  OfflinePaymentStore,
  RecordPayment,
  RecordResult,
} from "@/lib/zeffy/offline-payments";
import { RECORD_MESSAGES, UUID, type RecordPaymentState } from "./member-payments-state";

const STAFF_ID = "00000000-0000-4000-8100-000000000002";
const MEMBER: OfflineMember = {
  id: "00000000-0000-4000-8100-000000000031",
  email: "curtis.bell@example.com",
  firstName: "Curtis",
  lastName: "Bell",
  expiresAt: "2027-01-15T18:00:00+00:00",
};
const PAYMENT_ID = "00000000-0000-4000-8200-0000000000a1";
const REQUEST_ID = "00000000-0000-4000-8200-0000000000b1";

const state = vi.hoisted(() => ({
  signedIn: true,
  staff: true,
  member: null as OfflineMember | null,
  record: [] as RecordResult[],
  recorded: [] as RecordPayment[],
  notInZeffy: [] as string[],
  zeffyOptions: [] as unknown[],
  after: [] as (() => unknown)[],
}));

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/server", () => ({
  after: vi.fn((task: () => unknown) => state.after.push(task)),
}));
vi.mock("@/lib/auth/user", () => ({
  requireUser: vi.fn(async (returnTo: string) => {
    if (!state.signedIn) throw new Error(`NEXT_REDIRECT /sign-in?next=${returnTo}`);
    return { id: STAFF_ID, email: "riley.staff@example.com" };
  }),
}));
vi.mock("./members", () => ({ seesMemberList: vi.fn(async () => state.staff) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/mailerlite/on-change", () => ({ syncMembersToMailerLite: vi.fn() }));
vi.mock("@/lib/zeffy/client", () => ({
  getZeffyClient: vi.fn((options: unknown) => {
    state.zeffyOptions.push(options);
    return null;
  }),
}));
vi.mock("@/lib/zeffy/offline-payment-store", () => ({
  createOfflinePaymentStore: (): OfflinePaymentStore => ({
    member: async () => state.member,
    record: async (payment) => {
      state.recorded.push(payment);
      const next = state.record.shift();
      if (!next) throw new Error("record_offline_payment failed: XX000 the database is down");
      return next;
    },
    claimWrite: async () => true,
    payment: async (id) => ({
      id,
      kind: "check",
      profileId: MEMBER.id,
      level: "sponsor",
      paidAt: "2026-11-27T18:00:00+00:00",
      createdAt: "2026-11-30T15:00:00+00:00",
      inZeffy: false,
      zeffyPaymentId: null,
      zeffyError: null,
    }),
    ratesFor: async () => [],
    isRecorded: async () => false,
    handRecordedOnReview: async () => false,
    inZeffy: async () => "recorded",
    notInZeffy: async (_id, reason) => {
      state.notInZeffy.push(reason);
    },
  }),
}));

const { refresh } = await import("next/cache");
const { requireUser } = await import("@/lib/auth/user");
const { syncMembersToMailerLite } = await import("@/lib/mailerlite/on-change");
const { recordPayment } = await import("./member-payment-actions");

const IDLE: RecordPaymentState = { status: "idle" };

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

const FIELDS = {
  profileId: MEMBER.id,
  requestId: REQUEST_ID,
  kind: "check",
  level: "sponsor",
  paidOn: "2026-11-27",
};

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  // Monday, November 30, 2026, 9:00 Central.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T15:00:00Z"));
  Object.assign(state, {
    signedIn: true,
    staff: true,
    member: MEMBER,
    record: [],
    recorded: [],
    notInZeffy: [],
    zeffyOptions: [],
    after: [],
  });
  vi.mocked(refresh).mockClear();
  vi.mocked(requireUser).mockClear();
  vi.mocked(syncMembersToMailerLite).mockClear();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  consoleError.mockRestore();
});

describe("recordPayment", () => {
  it("records the check as the staff member, extends the membership, and says Zeffy isn't connected", async () => {
    state.record = [
      { outcome: "recorded", paymentId: PAYMENT_ID, expiresAt: "2028-01-15T18:00:00+00:00" },
    ];

    const result = await recordPayment(IDLE, form(FIELDS));

    expect(state.recorded).toEqual([
      {
        requestId: REQUEST_ID,
        profileId: MEMBER.id,
        kind: "check",
        level: "sponsor",
        amountCents: 50000,
        paidAt: new Date("2026-11-27T18:00:00Z"),
        expiresAtWas: MEMBER.expiresAt,
        periodEnd: new Date("2028-01-15T18:00:00Z"),
        recordedBy: STAFF_ID,
      },
    ]);
    expect(result).toEqual({
      status: "recorded",
      zeffy: "waiting",
      message:
        "Recorded: a check of $500.00 (Sponsor) from Curtis Bell, paid Friday, November 27, " +
        "2026. Their membership now runs until Saturday, January 15, 2028. It isn't in Zeffy " +
        "yet: The website isn't connected to Zeffy yet. The website tries again every night.",
      requestId: expect.stringMatching(UUID),
    });
    // The next payment is a new one.
    expect(result.status === "recorded" && result.requestId).not.toBe(REQUEST_ID);
    expect(state.notInZeffy).toEqual(["not_connected"]);
    // Zeffy's requests stop waiting before the visitor does.
    expect(state.zeffyOptions).toEqual([{ deadline: Date.now() + 20_000 }]);
    // MailerLite's groups follow the new membership after the answer, and the page shows it.
    expect(state.after).toHaveLength(1);
    await state.after[0]();
    expect(syncMembersToMailerLite).toHaveBeenCalledWith([MEMBER.id]);
    expect(refresh).toHaveBeenCalledOnce();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("sends a visitor to sign in, back to the member's page, and records nothing", async () => {
    state.signedIn = false;

    await expect(recordPayment(IDLE, form(FIELDS))).rejects.toThrow(
      `NEXT_REDIRECT /sign-in?next=/admin/members/${MEMBER.id}`,
    );
    expect(state.recorded).toEqual([]);
  });

  it("refuses a member who isn't an administrator or membership manager", async () => {
    state.staff = false;

    expect(await recordPayment(IDLE, form(FIELDS))).toEqual({
      status: "error",
      field: null,
      message: RECORD_MESSAGES.notStaff,
      values: { kind: "check", level: "sponsor", paidOn: "2026-11-27" },
      requestId: REQUEST_ID,
    });
    expect(state.recorded).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>, string | null, string]>([
    ["no kind", { kind: "" }, "kind", RECORD_MESSAGES.kindMissing],
    ["a kind that isn't check or cash", { kind: "zeffy" }, "kind", RECORD_MESSAGES.kindMissing],
    ["a level that doesn't exist", { level: "patron" }, "level", RECORD_MESSAGES.levelMissing],
    ["no day", { paidOn: "" }, "paidOn", RECORD_MESSAGES.paidOnMissing],
    ["a day in the future", { paidOn: "2026-12-01" }, "paidOn", RECORD_MESSAGES.paidOnFuture],
    ["a day over a year ago", { paidOn: "2025-11-01" }, "paidOn", RECORD_MESSAGES.paidOnTooOld],
  ])("refuses %s on its field, keeping what was sent", async (_what, change, field, message) => {
    const fields = { ...FIELDS, ...change };

    expect(await recordPayment(IDLE, form(fields))).toEqual({
      status: "error",
      field,
      message,
      values: { kind: fields.kind, level: fields.level, paidOn: fields.paidOn },
      requestId: REQUEST_ID,
    });
    expect(state.recorded).toEqual([]);
  });

  it("refuses a made-up member id before anything else", async () => {
    expect(await recordPayment(IDLE, form({ ...FIELDS, profileId: "nobody" }))).toMatchObject({
      status: "error",
      message: RECORD_MESSAGES.unavailable,
    });
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("refuses a made-up request id, with a new one for the next try", async () => {
    const result = await recordPayment(IDLE, form({ ...FIELDS, requestId: "again" }));

    expect(result).toMatchObject({ status: "error", message: RECORD_MESSAGES.unavailable });
    expect(result.status === "error" && result.requestId).toMatch(UUID);
    expect(state.recorded).toEqual([]);
  });

  it("says when the member's account is gone", async () => {
    state.member = null;

    expect(await recordPayment(IDLE, form(FIELDS))).toMatchObject({
      status: "error",
      message: RECORD_MESSAGES.noMember,
    });
    expect(state.recorded).toEqual([]);
  });

  it("records a form sent twice once, and gives a new request id for the next payment", async () => {
    state.record = [
      {
        outcome: "already_recorded",
        paymentId: PAYMENT_ID,
        expiresAt: "2028-01-15T18:00:00+00:00",
      },
    ];

    const result = await recordPayment(IDLE, form(FIELDS));

    expect(result).toMatchObject({ status: "error", message: RECORD_MESSAGES.alreadyRecorded });
    expect(result.status === "error" && result.requestId).not.toBe(REQUEST_ID);
    expect(state.notInZeffy).toEqual([]);
    expect(state.after).toEqual([]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("logs a failure by profile id, never the member's address, and asks to try again", async () => {
    const result = await recordPayment(IDLE, form(FIELDS));

    expect(result).toMatchObject({ status: "error", message: RECORD_MESSAGES.unavailable });
    expect(result.status === "error" && result.requestId).toBe(REQUEST_ID);
    expect(consoleError).toHaveBeenCalledOnce();
    const line = consoleError.mock.calls[0].map(String).join(" ");
    expect(line).toContain(`profile ${MEMBER.id}`);
    expect(line).not.toContain(MEMBER.email);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
