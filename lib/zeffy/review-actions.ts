"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth/user";
import { syncMembersToMailerLite } from "@/lib/mailerlite/on-change";
import { isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { upsertZeffyContact } from "./contacts";
import { decidePayment, parseMembershipPayment, type MembershipPayment } from "./membership";
import {
  recordMembershipPayment,
  type EventDeps,
  type NewMember,
  type ReviewReason,
} from "./payments";
import { membershipRate, reviewAccess } from "./review";
import {
  PAYMENT_REVIEW_PATH,
  REVIEW_MESSAGES,
  alreadyMappedMessage,
  checkZeffyId,
  closedMessage,
  formatAmount,
  fullName,
  isReviewIntent,
  mappedMessage,
  mappingAddedMessage,
  mappingChangedMessage,
  mappingRemovedMessage,
  parseReviewTarget,
  processedMessage,
  welcomeFailedMessage,
  type AddMappingState,
  type FlagMember,
  type MappingField,
  type ReviewState,
  type ReviewTarget,
  type ZeffyRate,
} from "./review-state";
import { zeffyEventDeps } from "./run-events";

// The payment review list's Server Functions (app/admin/payments; backlog M-5, decision 0007).
// Anyone can call a Server Function, so each checks the session and the role itself: administrators
// and membership managers review payments, and only administrators change the level mapping.
//
// Closing a flag and changing the mapping run as the signed-in staff member, so row level security
// enforces the same rules: only an open flag, closed in their own name, as resolved or dismissed
// (supabase/migrations/20261129223846_zeffy_payments.sql); the mapping for administrators only
// (20261127231530_zeffy_level_mappings.sql), and a trigger records every change to it, in the
// administrator's name (20261130052000_zeffy_level_mapping_changes.sql). A decision applies only
// to the flag the list showed: a payment flagged again since (refunded after it was applied, say)
// is left for a fresh look.
//
// Processing a payment again puts it through the webhook's own rules (lib/zeffy/payments.ts) with
// the service role, after the role check: it may make the buyer's account and send the welcome
// email, and closes the flag as reprocessed, by the staff member. Where ZEFFY_API_KEY is set, it
// reads the payment from Zeffy first and goes by Zeffy's copy, so a refund or a deletion the site
// never heard of (every delivery of the webhook failed, and the payment is older than the nightly
// reconciliation reads) isn't applied; if Zeffy can't be read, nothing changes. Without the key
// (locally, in CI and in the end-to-end tests: decision 0007) it goes by the stored details.

type Done = { status: "done" | "error"; message: string };

const failed = (message: string): Done => ({ status: "error", message });

/** Processing reads the payment from Zeffy again: Zeffy's requests stop waiting after this long. */
const PROCESS_BUDGET_MS = 20_000;

/** Why a decision on the flag the list showed matched nothing. */
async function whyNot(supabase: SupabaseClient, target: ReviewTarget): Promise<string> {
  const { data, error } = await supabase
    .from("payments")
    .select("review_reason, flagged_at, reviewed_at")
    .eq("id", target.paymentId)
    .maybeSingle();
  if (error) {
    console.error("Reading a payment after a refused decision failed:", error.code, error.message);
    return REVIEW_MESSAGES.unavailable;
  }
  const row = data as {
    review_reason: string | null;
    flagged_at: string | null;
    reviewed_at: string | null;
  } | null;
  if (!row || row.review_reason === null) return REVIEW_MESSAGES.gone;
  if (row.flagged_at !== target.flaggedAt) return REVIEW_MESSAGES.changed;
  if (row.reviewed_at !== null) return REVIEW_MESSAGES.closed;
  return REVIEW_MESSAGES.unavailable;
}

async function closeFlag(
  supabase: SupabaseClient,
  userId: string,
  target: ReviewTarget,
  outcome: "resolved" | "dismissed",
): Promise<Done> {
  const { data, error } = await supabase
    .from("payments")
    .update({ reviewed_at: new Date().toISOString(), reviewed_by: userId, review_outcome: outcome })
    .eq("id", target.paymentId)
    .eq("flagged_at", target.flaggedAt)
    .is("reviewed_at", null)
    .select("amount_cents, currency")
    .maybeSingle();
  if (error?.code === "42501") return failed(REVIEW_MESSAGES.notStaff);
  if (error) {
    throw new Error(
      `Closing payment ${target.paymentId}'s flag failed: ${error.code} ${error.message}`,
    );
  }
  if (!data) return failed(await whyNot(supabase, target));
  const { amount_cents, currency } = data as { amount_cents: number; currency: string };
  return { status: "done", message: closedMessage(outcome, formatAmount(amount_cents, currency)) };
}

/**
 * The payment's Zeffy details and the flag's reason and member (with their name and address, as the
 * list shows them, when row level security lets the staff member read them), if the list's flag is
 * still open and has one of `reasons`; otherwise what to tell the staff member.
 */
async function openFlag(
  supabase: SupabaseClient,
  target: ReviewTarget,
  reasons: readonly ReviewReason[],
): Promise<
  | {
      payment: MembershipPayment;
      reason: ReviewReason;
      profileId: string | null;
      member: FlagMember | null;
    }
  | { refused: Done }
> {
  const { data, error } = await supabase
    .from("payments")
    .select(
      "review_reason, flagged_at, reviewed_at, zeffy_details, profile_id, member:profiles!payments_profile_id_fkey(first_name, last_name, email)",
    )
    .eq("id", target.paymentId)
    .maybeSingle();
  if (error) {
    throw new Error(`Reading payment ${target.paymentId} failed: ${error.code} ${error.message}`);
  }
  const row = data as {
    review_reason: ReviewReason | null;
    flagged_at: string | null;
    reviewed_at: string | null;
    zeffy_details: unknown;
    profile_id: string | null;
    member: { first_name: string | null; last_name: string | null; email: string } | null;
  } | null;
  const refuse = (message: string) => ({ refused: failed(message) });
  if (!row || row.review_reason === null) return refuse(REVIEW_MESSAGES.gone);
  if (row.flagged_at !== target.flaggedAt) return refuse(REVIEW_MESSAGES.changed);
  if (row.reviewed_at !== null) return refuse(REVIEW_MESSAGES.closed);
  // The list offers this only for these reasons, so someone made the request up.
  if (!reasons.includes(row.review_reason)) return refuse(REVIEW_MESSAGES.unavailable);
  const parsed = parseMembershipPayment(row.zeffy_details);
  if (!parsed.ok) {
    console.error(`Payment ${target.paymentId}'s Zeffy details can't be read: ${parsed.problem}`);
    return refuse(REVIEW_MESSAGES.unavailable);
  }
  const profileId = row.profile_id ?? null;
  return {
    payment: parsed.payment,
    reason: row.review_reason,
    profileId,
    member:
      profileId && row.member
        ? {
            id: profileId,
            name: fullName(row.member.first_name, row.member.last_name),
            email: row.member.email,
          }
        : null,
  };
}

/**
 * What processing a payment again works with: the services, and the payment as Zeffy has it now
 * (`copy`): null when Zeffy has no such payment, undefined without ZEFFY_API_KEY.
 */
type ReadAgain = { deps: EventDeps; copy: MembershipPayment | null | undefined };

/** Reads the payment from Zeffy again, where ZEFFY_API_KEY is set; refuses if Zeffy can't be read. */
async function readAgain(payment: MembershipPayment): Promise<ReadAgain | { refused: Done }> {
  const deps = zeffyEventDeps(Date.now() + PROCESS_BUDGET_MS);
  if (deps.zeffy === null) return { deps, copy: undefined };
  let record: unknown;
  try {
    record = await deps.zeffy.getPaymentRecord(payment.id);
  } catch (cause) {
    console.error(`Reading payment ${payment.id} from Zeffy again failed:`, cause);
    return { refused: failed(REVIEW_MESSAGES.unavailable) };
  }
  if (record === null) return { deps, copy: null };
  const parsed = parseMembershipPayment(record);
  if (!parsed.ok) {
    // The problem names the fields, never their values.
    console.error(`Zeffy's copy of payment ${payment.id} can't be read: ${parsed.problem}`);
    return { refused: failed(REVIEW_MESSAGES.unavailable) };
  }
  return { deps, copy: parsed.payment };
}

/**
 * Whether all that Zeffy's copy has against the payment is its status, Stopped: once a member
 * cancels a renewal, Zeffy marks every payment of the subscription Stopped (its help article on
 * cancelling a recurring payment), the one that paid included, and the rules read only "succeeded"
 * as paid. A refund or a lost dispute counts first.
 */
function onlyRenewalStopped(copy: MembershipPayment): boolean {
  const decision = decidePayment(copy);
  return (
    decision.action === "ignore" &&
    decision.why === "not paid" &&
    copy.status.toLowerCase() === "stopped"
  );
}

/**
 * Puts the payment through the webhook's rules again, as the staff member `reviewerId`: as Zeffy has
 * it now (`copy`), or as stored (`stored`) without the key. For a payment flagged unmatched because
 * the buyer paid with a member's former sign-in address, that member is `formerAddressOf`: the
 * staff member has checked it's theirs, and the rules apply it to them or to nobody
 * (RecordOptions). `member` is that member as the list showed them, to name in the answer.
 */
async function processAgain(
  stored: MembershipPayment,
  { deps, copy }: ReadAgain,
  reviewerId: string,
  formerAddressOf: string | null = null,
  member: FlagMember | null = null,
): Promise<Done> {
  if (copy === null) {
    // Zeffy deletes only payments recorded by hand or imported: to the review list as deleted, as
    // the webhook does.
    const recorded = await deps.store.flagDeleted(stored.id);
    return failed(recorded ? REVIEW_MESSAGES.deletedInZeffy : REVIEW_MESSAGES.gone);
  }
  // A payment Zeffy marked Stopped since it went through is applied as it was then, without
  // auto-renew. The answers given with it come from Zeffy: the site doesn't keep them.
  const renewalStopped = copy !== undefined && onlyRenewalStopped(copy);
  const { items, buyer_questions } = copy ?? stored;
  const payment = renewalStopped ? { ...stored, items, buyer_questions } : (copy ?? stored);
  const changed = new Set<string>();
  const created: NewMember[] = [];
  /** The address of a welcome email that didn't go out. */
  let welcomeFailedTo: string | null = null;
  try {
    const result = await recordMembershipPayment(
      payment,
      {
        ...deps,
        sendWelcome: async (email) => {
          try {
            await deps.sendWelcome(email);
          } catch (cause) {
            welcomeFailedTo = email.email;
            throw cause;
          }
        },
      },
      {
        reviewedBy: reviewerId,
        formerAddressOf,
        onChange: (profileId) => changed.add(profileId),
        onCreated: (member) => created.push(member),
        // Read from Zeffy just now, so a payment applied before decides auto-renew again.
        current: payment === copy,
        renewalStopped,
      },
    );
    return processedMessage(payment, result, member);
  } catch (cause) {
    // The payment was applied (and its flag closed) before the email failed.
    if (welcomeFailedTo === null) throw cause;
    console.error(`The welcome email for payment ${payment.id} failed:`, cause);
    return { status: "done", message: welcomeFailedMessage(welcomeFailedTo) };
  } finally {
    // After the answer: the member's MailerLite groups follow the new membership (E-3), and a new
    // member's Zeffy contact gets their name (Z-4).
    if (changed.size > 0) after(() => syncMembersToMailerLite([...changed]));
    for (const member of created) after(() => upsertZeffyContact({ ...member, phone: null }));
  }
}

/** The level the mapping gives `rate`, or null. */
async function mappedLevel(
  supabase: SupabaseClient,
  rate: ZeffyRate,
): Promise<MembershipLevel | null> {
  const { data, error } = await supabase
    .from("zeffy_level_mappings")
    .select("level")
    .eq("campaign_id", rate.campaignId)
    .eq("rate_id", rate.rateId)
    .maybeSingle();
  if (error) throw new Error(`Reading the level mapping failed: ${error.code} ${error.message}`);
  const level = (data as { level?: unknown } | null)?.level;
  return isMembershipLevel(level) ? level : null;
}

/** Adds the flagged payment's rate to the mapping at `sentLevel`, then processes the payment. */
async function mapAndProcess(
  supabase: SupabaseClient,
  userId: string,
  target: ReviewTarget,
  sentLevel: unknown,
): Promise<Done> {
  if (!isMembershipLevel(sentLevel)) return failed(REVIEW_MESSAGES.levelMissing);
  const flag = await openFlag(supabase, target, ["unmapped_rate"]);
  if ("refused" in flag) return flag.refused;
  const { payment } = flag;
  const rate = membershipRate(payment);
  if (!rate) return failed(REVIEW_MESSAGES.unavailable);
  // Zeffy first: when it can't be read, the rate isn't added either.
  const read = await readAgain(payment);
  if ("refused" in read) return read.refused;

  const { error } = await supabase
    .from("zeffy_level_mappings")
    .insert({ campaign_id: rate.campaignId, rate_id: rate.rateId, level: sentLevel });
  if (error?.code === "42501") return failed(REVIEW_MESSAGES.notAdmin);
  if (error?.code === "23505") {
    // Mapped in the meantime: go on only if it's at the level chosen here.
    const level = await mappedLevel(supabase, rate);
    if (level !== sentLevel) {
      return failed(level ? alreadyMappedMessage(level) : REVIEW_MESSAGES.unavailable);
    }
  } else if (error) {
    throw new Error(
      `Adding rate ${rate.rateId} to the level mapping failed: ${error.code} ${error.message}`,
    );
  }
  const processed = await processAgain(payment, read, userId);
  return error
    ? processed
    : {
        status: processed.status,
        message: `${mappedMessage(rate, sentLevel)} ${processed.message}`,
      };
}

/**
 * The review list's buttons, which the pressed one names (`intent`): close the flag as resolved or
 * dismissed, process the payment again, or add its rate to the mapping and process it.
 */
export async function reviewPayment(
  _previous: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  const user = await requireUser(PAYMENT_REVIEW_PATH);
  const intent = formData.get("intent");
  const target = parseReviewTarget(formData);
  // The list never sends anything else, so someone made the request up.
  if (!target || !isReviewIntent(intent)) return failed(REVIEW_MESSAGES.unavailable);

  try {
    const access = await reviewAccess(user.id);
    if (!access.reviewsPayments) return failed(REVIEW_MESSAGES.notStaff);
    if (intent === "map" && !access.editsMapping) return failed(REVIEW_MESSAGES.notAdmin);
    const supabase = await createClient();
    try {
      if (intent === "resolve" || intent === "dismiss") {
        return await closeFlag(
          supabase,
          user.id,
          target,
          intent === "resolve" ? "resolved" : "dismissed",
        );
      }
      if (intent === "map") {
        return await mapAndProcess(supabase, user.id, target, formData.get("level"));
      }
      const flag = await openFlag(supabase, target, ["unmapped_rate", "unmatched"]);
      if ("refused" in flag) return flag.refused;
      // The member an unmatched flag names is one whose former address the buyer paid with: the
      // card applies the payment to them, and payments.ts applies it to them or to nobody (not to
      // someone who signs in with the address by now). An unmapped rate's member just had the
      // address then: the rules decide again.
      const formerAddressOf = flag.reason === "unmatched" ? flag.profileId : null;
      const read = await readAgain(flag.payment);
      return "refused" in read
        ? read.refused
        : await processAgain(
            flag.payment,
            read,
            user.id,
            formerAddressOf,
            formerAddressOf === null ? null : flag.member,
          );
    } finally {
      // The list is out of date whatever happened, so show it afresh.
      refresh();
    }
  } catch (cause) {
    console.error("Reviewing a payment failed:", cause);
    return failed(REVIEW_MESSAGES.unavailable);
  }
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Adds a rate to the level mapping, from the form's campaign id, rate id and level. */
export async function addLevelMapping(
  _previous: AddMappingState,
  formData: FormData,
): Promise<AddMappingState> {
  const user = await requireUser(PAYMENT_REVIEW_PATH);
  const values = {
    campaignId: text(formData.get("campaignId")),
    rateId: text(formData.get("rateId")),
    level: text(formData.get("level")),
  };
  const problem = (field: MappingField | null, message: string): AddMappingState => ({
    status: "error",
    field,
    message,
    values,
  });

  const campaignId = checkZeffyId(values.campaignId);
  if (!campaignId) return problem("campaignId", REVIEW_MESSAGES.campaignMissing);
  const rateId = checkZeffyId(values.rateId);
  if (!rateId) return problem("rateId", REVIEW_MESSAGES.rateMissing);
  const { level } = values;
  if (!isMembershipLevel(level)) return problem("level", REVIEW_MESSAGES.levelMissing);

  try {
    if (!(await reviewAccess(user.id)).editsMapping) return problem(null, REVIEW_MESSAGES.notAdmin);
    const supabase = await createClient();
    const { error } = await supabase
      .from("zeffy_level_mappings")
      .insert({ campaign_id: campaignId, rate_id: rateId, level });
    refresh();
    if (error?.code === "23505") return problem(null, REVIEW_MESSAGES.alreadyMapped);
    if (error?.code === "42501") return problem(null, REVIEW_MESSAGES.notAdmin);
    if (error) throw new Error(`${error.code} ${error.message}`);
    return { status: "added", message: mappingAddedMessage(rateId, level) };
  } catch (cause) {
    console.error("Adding a level mapping failed:", cause);
    return problem(null, REVIEW_MESSAGES.unavailable);
  }
}

/** Changes a mapped rate's level, or removes the rate (`intent`: change or remove). */
export async function updateLevelMapping(
  _previous: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  const user = await requireUser(PAYMENT_REVIEW_PATH);
  const intent = formData.get("intent");
  const campaignId = checkZeffyId(formData.get("campaignId"));
  const rateId = checkZeffyId(formData.get("rateId"));
  const level = formData.get("level");
  if ((intent !== "change" && intent !== "remove") || !campaignId || !rateId) {
    return failed(REVIEW_MESSAGES.unavailable);
  }
  if (intent === "change" && !isMembershipLevel(level)) return failed(REVIEW_MESSAGES.levelMissing);

  try {
    if (!(await reviewAccess(user.id)).editsMapping) return failed(REVIEW_MESSAGES.notAdmin);
    const supabase = await createClient();
    const mappings = supabase.from("zeffy_level_mappings");
    const changed = intent === "change" ? mappings.update({ level }) : mappings.delete();
    const { data, error } = await changed
      .eq("campaign_id", campaignId)
      .eq("rate_id", rateId)
      .select("rate_id")
      .maybeSingle();
    refresh();
    if (error?.code === "42501") return failed(REVIEW_MESSAGES.notAdmin);
    if (error) throw new Error(`${error.code} ${error.message}`);
    if (!data) return failed(REVIEW_MESSAGES.mappingGone);
    return {
      status: "done",
      message:
        intent === "change"
          ? mappingChangedMessage(rateId, level as MembershipLevel)
          : mappingRemovedMessage(rateId),
    };
  } catch (cause) {
    console.error("Changing the level mapping failed:", cause);
    return failed(REVIEW_MESSAGES.unavailable);
  }
}
