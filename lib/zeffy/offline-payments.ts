// Check and cash payments recorded on the members screen (backlog A-1, decision 0007, "Check/cash
// (A-1)"; docs/spec/architecture.md, "Zeffy → Supabase").
//
// recordOfflinePayment(): an administrator or membership manager records a payment a member made
// by check or cash. It's recorded with the member's new expiry at once, by M-5's rules
// (lib/zeffy/membership.ts), and then written to Zeffy, so Zeffy stays the Society's single ledger.
//
// writeOfflinePaymentToZeffy(): POST /api/v1/payments on the membership form, one ticket of the
// rate the level mapping gives the payment's level, paid by cheque or cash, for the member's
// address, dated the day it was paid. Zeffy emails the member its confirmation (decision 0007:
// Zeffy sends the receipts; the website sends none). The id Zeffy returns is stored with the
// payment, so the webhook and the nightly reconciliation find it recorded. When Zeffy refuses, can't
// be reached or isn't connected (no ZEFFY_API_KEY), the payment stays "not in Zeffy yet", with the
// reason, and the daily job calls this again (ReconciliationDeps.writeOfflinePayment).
//
// Zeffy takes no idempotency key, so a write whose answer never came may have gone through. Each
// write is marked "unconfirmed" before it's sent and keeps that mark unless Zeffy answers. An
// unconfirmed payment is looked for in Zeffy before it's written again, and linked when found. The
// webhook links it too if it gets there first (apply_zeffy_payment, in
// supabase/migrations/20261130073500_offline_payments.sql). One try at a time: each takes the
// payment's write first (payments.zeffy_write_claimed_at), so the website's write right after
// recording and the daily job's, or two daily runs', never both send it.
//
// Errors and logs name payments and profiles by id, never by email.
import { LEVEL_DUES } from "@/lib/members/levels";
import { societyInstant } from "@/lib/society-time";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { isZeffyError, type ZeffyClient } from "./client";
import { withoutAnswers } from "./directory-question";
import { membershipPeriodEnd, parseMembershipPayment, type MembershipPayment } from "./membership";
import { readZeffyProblem, type OfflineKind, type ZeffyWriteProblem } from "./offline-problems";
import type {
  ZeffyCampaign,
  ZeffyCampaignQuestion,
  ZeffyCreatePaymentRequest,
  ZeffyPayment,
} from "./schemas";

/**
 * Whether Zeffy also makes and emails a tax receipt for a check or cash membership payment. Off:
 * whether dues are tax-deductible is the Society's call (decision 0022).
 */
export const GENERATE_TAX_RECEIPT = false;

/** A member as the Zeffy write needs them. */
export interface OfflineMember {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  /** profiles.expires_at exactly as the database sent it: it goes back for the compare-and-set. */
  expiresAt: string | null;
}

/** A check or cash payment as the database holds it. */
export interface StoredOfflinePayment {
  id: string;
  kind: OfflineKind;
  /** Null once the member's profile is deleted. */
  profileId: string | null;
  level: MembershipLevel | null;
  /** ISO 8601. */
  paidAt: string;
  /** When it was recorded (ISO 8601): every write to Zeffy came after. */
  createdAt: string;
  inZeffy: boolean;
  zeffyPaymentId: string | null;
  zeffyError: string | null;
}

/** What record_offline_payment records. */
export interface RecordPayment {
  /** The form that was sent: a form sent twice is recorded once. */
  requestId: string;
  profileId: string;
  kind: OfflineKind;
  level: MembershipLevel;
  amountCents: number;
  paidAt: Date;
  /** The member's expires_at that periodEnd was worked out from. */
  expiresAtWas: string | null;
  periodEnd: Date;
  recordedBy: string;
}

export interface RecordResult {
  outcome: "recorded" | "already_recorded" | "stale";
  paymentId: string | null;
  /** The member's expires_at afterwards, as the database sent it. */
  expiresAt: string | null;
}

/** The database's side. lib/zeffy/offline-payment-store.ts keeps it in Supabase. */
export interface OfflinePaymentStore {
  member(profileId: string): Promise<OfflineMember | null>;
  record(payment: RecordPayment): Promise<RecordResult>;
  /**
   * Takes the payment's write to Zeffy for this try, unless Zeffy has the payment or another try
   * took it less than `leaseSeconds` before `at`. False when it isn't taken.
   */
  claimWrite(paymentId: string, at: Date, leaseSeconds: number): Promise<boolean>;
  payment(id: string): Promise<StoredOfflinePayment | null>;
  /** The membership rates the level mapping gives this level. */
  ratesFor(level: MembershipLevel): Promise<{ campaignId: string; rateId: string }[]>;
  /** Whether a payment with this Zeffy id is recorded already. */
  isRecorded(zeffyPaymentId: string): Promise<boolean>;
  /**
   * Whether the member has a payment recorded by hand in Zeffy that's on the review list without
   * having changed a membership, because of its rate or its address, at this level or with no level
   * yet: it may be their check or cash payment, recorded in Zeffy by hand.
   */
  handRecordedOnReview(profileId: string, level: MembershipLevel): Promise<boolean>;
  /** Stores Zeffy's id for the payment (record_offline_payment_in_zeffy). */
  inZeffy(
    paymentId: string,
    zeffyPaymentId: string,
    details: MembershipPayment | null,
  ): Promise<"recorded" | "already_recorded" | "conflict">;
  /** Records why the payment isn't in Zeffy, unless it is by now. */
  notInZeffy(paymentId: string, reason: string): Promise<void>;
}

export interface OfflinePaymentDeps {
  store: OfflinePaymentStore;
  /** Zeffy's client; null while ZEFFY_API_KEY isn't set. */
  zeffy: ZeffyClient | null;
  /** The current time in milliseconds. Defaults to Date.now. */
  clock?: () => number;
}

/** What a write to Zeffy came to. */
export type ZeffyWrite =
  | { status: "written"; zeffyPaymentId: string | null }
  | { status: "conflict"; zeffyPaymentId: string | null }
  | { status: "waiting"; problem: ZeffyWriteProblem; detail: string | null };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Pages of Zeffy payments looked through for an unconfirmed write. */
const SEARCH_PAGES = 3;
/**
 * How long a try holds a payment's write to Zeffy: far longer than a try takes (the members screen
 * gives Zeffy 20 seconds, the daily job less), so a try that stopped halfway frees it long before
 * the next night's.
 */
export const WRITE_LEASE_SECONDS = 120;

/** Zeffy's HTTP status and error code, when Zeffy answered with an error. */
function zeffyFailure(error: unknown): { status: number | null; code: string | null } | null {
  return isZeffyError(error) ? { status: error.status, code: error.code } : null;
}

/** Why a write that was sent failed: Zeffy refused it, or nobody can say whether it went through. */
function sentProblem(error: unknown): { problem: ZeffyWriteProblem; detail: string | null } {
  const failure = zeffyFailure(error);
  if (!failure || failure.status === null || failure.status >= 500) {
    return { problem: "unconfirmed", detail: failure?.status ? `HTTP ${failure.status}` : null };
  }
  if (failure.status === 429) return { problem: "busy", detail: null };
  if (failure.code === "organization_not_verified")
    return { problem: "not_verified", detail: null };
  return {
    problem: "refused",
    detail: [`HTTP ${failure.status}`, failure.code].filter(Boolean).join(" "),
  };
}

/** Why a request made before the write failed. Nothing was sent, so Zeffy has no new payment. */
function unsentProblem(error: unknown): { problem: ZeffyWriteProblem; detail: string | null } {
  const failure = zeffyFailure(error);
  if (failure?.status === 429) return { problem: "busy", detail: null };
  if (failure?.status && failure.status < 500) {
    return {
      problem: "refused",
      detail: [`HTTP ${failure.status}`, failure.code].filter(Boolean).join(" "),
    };
  }
  return { problem: "unreachable", detail: failure?.status ? `HTTP ${failure.status}` : null };
}

const fullName = (member: OfflineMember) =>
  [member.firstName, member.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");

/**
 * POST /api/v1/payments's body for a check or cash payment: one ticket of the level's rate on the
 * membership form, for the member's address and name, dated when it was paid, with Zeffy's
 * confirmation email to the member. The form's name and email questions are answered with the
 * member's; Zeffy refuses the payment if it requires an answer to anything else.
 */
export function offlinePaymentRequest({
  campaign,
  rateId,
  member,
  kind,
  paidAt,
}: {
  campaign: ZeffyCampaign;
  rateId: string;
  member: OfflineMember;
  kind: OfflineKind;
  paidAt: Date;
}): ZeffyCreatePaymentRequest {
  const name = fullName(member);
  const answer = (question: ZeffyCampaignQuestion): string | null => {
    if (question.type === "email") return member.email;
    if (question.type === "name") return name || null;
    return null;
  };
  const answers = (scope: ZeffyCampaignQuestion["scope"]) =>
    (campaign.questions ?? [])
      .filter(
        (question) =>
          question.scope === scope &&
          (scope === "buyer" ||
            question.rate_ids.length === 0 ||
            question.rate_ids.includes(rateId)),
      )
      .flatMap((question) => {
        const text = answer(question);
        return text === null ? [] : [{ question_id: question.id, answer: text }];
      });
  const perTicket = answers("per_ticket");
  const buyer = answers("buyer");
  return {
    campaign_id: campaign.id,
    tickets: [
      {
        rate_id: rateId,
        quantity: 1,
        ...(perTicket.length > 0 ? { attendees: [{ answers: perTicket }] } : {}),
      },
    ],
    ...(buyer.length > 0 ? { answers: buyer } : {}),
    payment_method: kind === "check" ? "cheque" : "cash",
    email: member.email,
    ...(member.firstName?.trim() ? { first_name: member.firstName.trim() } : {}),
    ...(member.lastName?.trim() ? { last_name: member.lastName.trim() } : {}),
    payment_date: paidAt.toISOString(),
    send_confirmation_email: true,
    generate_tax_receipt: GENERATE_TAX_RECEIPT,
  };
}

/**
 * The payment in Zeffy that an unconfirmed write made, if it did: one recorded by hand (type
 * manual) on the membership form, for the member's address and the level's rate, created since the
 * payment was made or recorded, that the website hasn't recorded yet.
 */
async function findWritten(
  payment: StoredOfflinePayment,
  member: OfflineMember,
  rate: { campaignId: string; rateId: string },
  zeffy: ZeffyClient,
  store: OfflinePaymentStore,
): Promise<MembershipPayment | null> {
  const from = Math.min(Date.parse(payment.paidAt), Date.parse(payment.createdAt)) - DAY_MS;
  const records = await zeffy.listPaymentRecords(
    { campaign: rate.campaignId, created: { gte: new Date(from) } },
    { maxPages: SEARCH_PAGES },
  );
  const email = member.email.trim().toLowerCase();
  for (const record of records) {
    const parsed = parseMembershipPayment(record);
    if (!parsed.ok) continue;
    const found = parsed.payment;
    if (found.type !== "manual") continue;
    if (found.buyer.email?.trim().toLowerCase() !== email) continue;
    if (!found.items.some((item) => item.type === "ticket" && item.rate_id === rate.rateId)) {
      continue;
    }
    if (await store.isRecorded(found.id)) continue;
    return found;
  }
  return null;
}

/**
 * Writes the check or cash payment to Zeffy, unless Zeffy has it already, and records the outcome
 * with the payment. Throws when the database fails; a write that was sent by then stays marked
 * "unconfirmed", so the next try looks for it in Zeffy first.
 */
export async function writeOfflinePaymentToZeffy(
  paymentId: string,
  deps: OfflinePaymentDeps,
): Promise<ZeffyWrite> {
  const { store, zeffy, clock = Date.now } = deps;
  // One try at a time. Zeffy takes no idempotency key, so the website's write right after
  // recording and the daily job's (or two daily runs') would otherwise both send the payment, and
  // the webhook would apply Zeffy's second payment as a new one: a second year. The payment is read
  // after the claim, so it carries the last try's 'unconfirmed' mark.
  const claimed = await store.claimWrite(paymentId, new Date(clock()), WRITE_LEASE_SECONDS);
  const payment = await store.payment(paymentId);
  if (!payment) throw new Error(`There's no check or cash payment ${paymentId}`);
  // In Zeffy already, or counted as in Zeffy with two records to sort out: never written again.
  if (payment.inZeffy) {
    return {
      status: payment.zeffyError === "conflict" ? "conflict" : "written",
      zeffyPaymentId: payment.zeffyPaymentId,
    };
  }
  // Another try is writing it: that try records what comes of it.
  if (!claimed) return { status: "waiting", problem: "writing", detail: null };

  const wait = async (
    problem: ZeffyWriteProblem,
    detail: string | null = null,
  ): Promise<ZeffyWrite> => {
    await store.notInZeffy(paymentId, detail ? `${problem}: ${detail}` : problem);
    return { status: "waiting", problem, detail };
  };
  const linked = async (zeffyPaymentId: string, details: MembershipPayment | null) => {
    const kept = details && withoutAnswers(details);
    const outcome = await store.inZeffy(paymentId, zeffyPaymentId, kept);
    return outcome === "conflict"
      ? ({ status: "conflict", zeffyPaymentId } as const)
      : ({ status: "written", zeffyPaymentId } as const);
  };

  if (!zeffy) return wait("not_connected");
  const member = payment.profileId ? await store.member(payment.profileId) : null;
  if (!member) return wait("no_member");
  const rates = payment.level ? await store.ratesFor(payment.level) : [];
  if (rates.length === 0) return wait("no_rate");
  if (rates.length > 1) return wait("several_rates");
  const [rate] = rates;

  let campaign: ZeffyCampaign | null;
  try {
    if (readZeffyProblem(payment.zeffyError)?.problem === "unconfirmed") {
      const found = await findWritten(payment, member, rate, zeffy, store);
      if (found) return await linked(found.id, found);
    }
    campaign = await zeffy.getCampaign(rate.campaignId);
  } catch (error) {
    const { problem, detail } = unsentProblem(error);
    // Still unconfirmed: the look-up didn't finish, so an earlier write may yet be in Zeffy.
    if (readZeffyProblem(payment.zeffyError)?.problem === "unconfirmed") {
      return { status: "waiting", problem: "unconfirmed", detail: null };
    }
    return wait(problem, detail);
  }
  if (!campaign) return wait("no_campaign");

  // Someone may have recorded this payment in Zeffy by hand, and it went to the review list (a rate
  // the level mapping doesn't have, or the member's former address). Processed there, it's linked
  // to this one (apply_zeffy_payment). Written now, Zeffy would have it twice, and the one on the
  // list would then be applied as a second year. So this one waits until that one is processed.
  if (payment.level && (await store.handRecordedOnReview(member.id, payment.level))) {
    return wait("hand_recorded");
  }

  // From here on, Zeffy may record the payment even if its answer never arrives.
  await store.notInZeffy(paymentId, "unconfirmed");
  let created: ZeffyPayment;
  try {
    created = await zeffy.createOfflinePayment(
      offlinePaymentRequest({
        campaign,
        rateId: rate.rateId,
        member,
        kind: payment.kind,
        paidAt: new Date(payment.paidAt),
      }),
    );
  } catch (error) {
    const { problem, detail } = sentProblem(error);
    return problem === "unconfirmed"
      ? { status: "waiting", problem, detail }
      : wait(problem, detail);
  }
  const parsed = parseMembershipPayment(created);
  return linked(created.id, parsed.ok ? parsed.payment : null);
}

/** What recording a check or cash payment came to. */
export type RecordOutcome =
  | {
      outcome: "recorded";
      paymentId: string;
      /** The member's new expiry, as the database sent it. */
      expiresAt: string;
      zeffy: ZeffyWrite;
    }
  /** The form was sent before: nothing was recorded again. */
  | { outcome: "already_recorded"; paymentId: string; expiresAt: string | null }
  | { outcome: "no_member" };

/** How many times a payment is worked out again when the member's expiry keeps changing. */
const MAX_TRIES = 4;

/** Noon on the Society's calendar, the day a check or cash payment was made (YYYY-MM-DD). */
export function offlinePaidAt(paidOn: string, now: Date): Date {
  const [year, month, day] = paidOn.split("-").map(Number);
  const noon = societyInstant({ year, month, day, hour: 12, minute: 0 });
  // A payment made today, recorded before noon, is dated now.
  return noon.getTime() > now.getTime() ? now : noon;
}

/** The yearly dues of a level, in cents: what a check or cash payment for it is recorded at. */
export function duesCents(level: MembershipLevel): number {
  const dues = LEVEL_DUES.find((each) => each.level === level);
  if (!dues) throw new Error(`No dues for level ${level}`);
  return dues.pricePerYear * 100;
}

/**
 * Records a check or cash payment for the member and extends their membership by it (M-5's rules:
 * a year on from the current expiry if it hasn't passed, otherwise a year from the payment), then
 * writes it to Zeffy. A form sent twice (`requestId`) records the payment once.
 */
export async function recordOfflinePayment(
  input: {
    requestId: string;
    profileId: string;
    kind: OfflineKind;
    level: MembershipLevel;
    /** The day it was paid, on the Society's calendar (YYYY-MM-DD). */
    paidOn: string;
    recordedBy: string;
  },
  deps: OfflinePaymentDeps,
): Promise<RecordOutcome> {
  const { store, clock = Date.now } = deps;
  const paidAt = offlinePaidAt(input.paidOn, new Date(clock()));
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    const member = await store.member(input.profileId);
    if (!member) return { outcome: "no_member" };
    const result = await store.record({
      requestId: input.requestId,
      profileId: member.id,
      kind: input.kind,
      level: input.level,
      amountCents: duesCents(input.level),
      paidAt,
      expiresAtWas: member.expiresAt,
      periodEnd: membershipPeriodEnd({
        expiresAt: member.expiresAt === null ? null : new Date(member.expiresAt),
        paidAt,
        currentPeriodEnd: null,
      }),
      recordedBy: input.recordedBy,
    });
    if (result.outcome === "stale") continue;
    if (result.paymentId === null) throw new Error("record_offline_payment returned no payment");
    if (result.outcome === "already_recorded") {
      return {
        outcome: "already_recorded",
        paymentId: result.paymentId,
        expiresAt: result.expiresAt,
      };
    }
    if (result.expiresAt === null) throw new Error("record_offline_payment returned no expiry");
    let zeffy: ZeffyWrite;
    try {
      zeffy = await writeOfflinePaymentToZeffy(result.paymentId, deps);
    } catch (error) {
      // The payment is recorded whatever happens here: the daily job writes it to Zeffy, and looks
      // for it there first if the write may have been sent.
      console.error(`Writing payment ${result.paymentId} to Zeffy failed:`, error);
      zeffy = { status: "waiting", problem: "unconfirmed", detail: null };
    }
    return { outcome: "recorded", paymentId: result.paymentId, expiresAt: result.expiresAt, zeffy };
  }
  throw new Error(
    `The member's expiry kept changing while a payment for profile ${input.profileId} was recorded`,
  );
}
