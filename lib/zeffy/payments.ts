// Turning Zeffy membership payments into membership periods (backlog M-5, decision 0007;
// docs/spec/architecture.md, "Zeffy → Supabase"). Supabase stays the source of truth for who is a
// member and until when. Payments come from the webhook's stored events (processZeffyEvents) and,
// later, from the nightly reconciliation; both go through recordMembershipPayment(), and so does an
// administrator's "process again" on the review list.
//
// For a payment that can change a membership (lib/zeffy/membership.ts decides from the payment):
//   1. the level comes from the level mapping; a rate that isn't mapped goes to the review list;
//   2. the member is the profile with the buyer's email, whatever its case. With none, an account
//      is made for that address (the member signs in with it, by email link), unless a member
//      signed in with it before and changed it since: Zeffy's renewals may keep the address typed
//      at the first checkout, but the address may be someone else's by then, so the payment goes
//      to the review list, naming that member, for a person to check (an administrator's "process
//      again" then applies it to them, and to nobody else: RecordOptions.formerAddressOf). With two
//      or more, or when Supabase Auth won't make an account for the address, the payment goes to
//      the review list;
//   3. the new expiry is worked out from the member's current one, and apply_zeffy_payment records
//      the payment and changes the profile together, only once per payment. If the member's expiry
//      changed in between (another payment), it starts again from step 2.
// An Artist's payment also has their answer about being in the public Artist Directory, if the form
// asked (lib/zeffy/directory-question.ts). It's recorded once the payment is applied, and counts
// until they choose something else on My Account.
// A payment that starts someone's first membership sends the welcome email, with a sign-in link.
// A Zeffy payment applied before keeps deciding the member's auto-renew while it's their latest:
// read again from Zeffy (payment.updated, the reconciliation), it turns auto-renew off once it no
// longer stands as paid or its subscription stopped, which is how a renewal cancelled in Zeffy
// shows. A check or cash payment decides nothing: it has no subscription.
// Nothing here removes access: refunds and lost disputes go to the review list for a person.
//
// Errors name payments and profiles by id, never by email.
import type { MembershipLevel } from "@/sanity/schemas/options";
import { directoryAnswer, withoutAnswers } from "./directory-question";
import {
  currentPeriodEnd,
  decidePayment,
  membershipPeriodEnd,
  paidAt,
  parseMembershipPayment,
  autoRenews,
  type MembershipPayment,
} from "./membership";

/** Why a payment is on the admin review list (payments.review_reason). */
export type ReviewReason = "unmapped_rate" | "unmatched" | "refunded" | "dispute_lost" | "deleted";

/** A member found by email (members_with_email). */
export interface MemberRecord {
  id: string;
  /** profiles.expires_at exactly as the database sent it: it goes back for the compare-and-set. */
  expiresAt: string | null;
}

/** A member who signed in with an address before and doesn't now (members_with_former_email). */
export interface FormerMemberRecord extends MemberRecord {
  /** The address they sign in with now. */
  email: string;
}

/** What apply_zeffy_payment records and changes. */
export interface ApplyPayment {
  zeffyPaymentId: string;
  profileId: string;
  /** The member's expires_at that periodEnd was worked out from. */
  expiresAtWas: string | null;
  periodEnd: Date;
  level: MembershipLevel;
  autoRenew: boolean;
  amountCents: number;
  currency: string;
  paidAt: Date;
  firstName: string | null;
  lastName: string | null;
  details: MembershipPayment;
  /** The administrator processing a flagged payment again, or null. */
  reviewedBy: string | null;
}

export interface ApplyResult {
  /**
   * linked: the payment was on the review list without having changed a membership, and it's the
   * member's check or cash payment waiting for Zeffy (recorded in Zeffy by hand): the two are
   * linked now, and the membership is as it was.
   */
  outcome: "applied" | "already_applied" | "linked" | "stale";
  /** payments.id. */
  paymentId: string | null;
  /** The member's expires_at afterwards, as the database sent it. */
  expiresAt: string | null;
  welcomeDue: boolean;
}

/** What flag_zeffy_payment records. */
export interface FlagPayment {
  zeffyPaymentId: string;
  reason: Exclude<ReviewReason, "deleted">;
  profileId: string | null;
  level: MembershipLevel | null;
  amountCents: number;
  currency: string;
  paidAt: Date;
  details: MembershipPayment;
}

/** A payment applied before, read again from Zeffy: what follow_zeffy_renewal records. */
export interface FollowRenewal {
  zeffyPaymentId: string;
  /** The member's auto-renew, if this is their latest Zeffy payment (autoRenews). */
  autoRenew: boolean;
  details: MembershipPayment;
}

export interface FollowedRenewal {
  /** changed: auto-renew changed; not_applied: the site never applied the payment. */
  outcome: "changed" | "unchanged" | "not_applied";
  /** The member the payment was applied to, or null. */
  profileId: string | null;
}

/**
 * Supabase Auth won't make an account for the address: it refuses some that a checkout may take
 * (accents, quotes, a trailing dot). Trying again would fail the same way. The message holds no
 * address.
 */
export class AddressRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AddressRefusedError";
  }
}

/** The payments' side of the database. lib/zeffy/payment-store.ts keeps it in Supabase. */
export interface PaymentStore {
  /** The level the mapping gives this campaign and rate, or null when it isn't mapped. */
  levelFor(campaignId: string, rateId: string): Promise<MembershipLevel | null>;
  /** The members whose profile has this email, whatever its case. */
  membersWithEmail(email: string): Promise<MemberRecord[]>;
  /**
   * The members who signed in with this email before, whatever its case, and don't now: they
   * changed their sign-in address (email_address_changes).
   */
  membersWithFormerEmail(email: string): Promise<FormerMemberRecord[]>;
  /**
   * Makes the account and profile of a new member; null when the email already has one. Throws
   * AddressRefusedError when Supabase Auth refuses the address.
   */
  createMember(email: string): Promise<string | null>;
  apply(payment: ApplyPayment): Promise<ApplyResult>;
  flag(payment: FlagPayment): Promise<"flagged" | "already_flagged" | "already_applied">;
  /**
   * For a payment just read again from Zeffy, whatever its status: when the site applied it and
   * it's the member's latest Zeffy payment, their auto-renew follows it (a check or cash payment
   * decides nothing). Changes nothing else, and nothing at all for a payment the site never
   * applied.
   */
  followRenewal(payment: FollowRenewal): Promise<FollowedRenewal>;
  /** Flags a recorded payment as deleted in Zeffy; false when the site never recorded it. */
  flagDeleted(zeffyPaymentId: string): Promise<boolean>;
  /**
   * Records whether an Artist, with this payment, asked to be left out of the Artist Directory, and
   * says whether they're opted out now: what they've chosen since then stands.
   */
  recordDirectoryAnswer(zeffyPaymentId: string, optedOut: boolean): Promise<boolean>;
  /**
   * Takes the payment's welcome email for this run, as of `at`: false when it isn't due, or when
   * another run took it less than `leaseSeconds` ago and may still be sending it.
   */
  claimWelcome(paymentId: string, at: Date, leaseSeconds: number): Promise<boolean>;
  /** Gives back the welcome email this run took at `claimedAt`, unsent, for the next try. */
  releaseWelcome(paymentId: string, claimedAt: Date): Promise<void>;
  /** Records that the payment's welcome email went out. */
  welcomeSent(paymentId: string, at: Date): Promise<void>;
}

/** What the welcome email needs (emails/welcome.tsx). */
export interface WelcomeEmail {
  /** Zeffy's id for the payment: the email's idempotency key. */
  zeffyPaymentId: string;
  email: string;
  firstName: string | null;
  level: MembershipLevel;
  /** profiles.expires_at. */
  expiresAt: string;
  autoRenew: boolean;
  /** An Artist who doesn't want to be in the Artist Directory. */
  optedOut: boolean;
}

/** Sends the welcome email; throws if it wasn't sent. lib/zeffy/welcome.ts makes one. */
export type SendWelcome = (email: WelcomeEmail) => Promise<void>;

export interface PaymentDeps {
  store: PaymentStore;
  sendWelcome: SendWelcome;
  /** The current time in milliseconds. Defaults to Date.now. */
  clock?: () => number;
}

/** A member whose account a payment made, for their Zeffy contact (Z-4, lib/zeffy/contacts.ts). */
export interface NewMember {
  profileId: string;
  /** The buyer's address exactly as Zeffy has it: Zeffy files its contact under it. */
  email: string;
  firstName: string | null;
  lastName: string | null;
}

export interface RecordOptions {
  /** The administrator processing a flagged payment again (the review list, part 4). */
  reviewedBy?: string | null;
  /**
   * The member a staff member applies the payment to from the review list: the one its flag names
   * because the buyer paid with that member's former sign-in address, after the staff member has
   * checked that it's theirs. The payment goes to that member or to nobody. It's applied to them
   * while nobody signs in with the address and they did before, or while they sign in with it
   * again themselves. Once someone else signs in with it, nothing changes, the flag included
   * (outcome address_taken): the payment may be that person's by now, and the staff member checked
   * it against the member alone. No account is ever made for the address.
   */
  formerAddressOf?: string | null;
  /** Called with each member whose profile the payment changed, for the MailerLite sync. */
  onChange?: (profileId: string) => void;
  /** Called with the member when the payment made their account, for their Zeffy contact. */
  onCreated?: (member: NewMember) => void;
  /**
   * The payment as Zeffy has it now, read from its API for this run (payment.updated, the
   * reconciliation), not the copy a webhook event carries from when it was sent. Only then can a
   * payment applied before turn its member's auto-renew off: an event's copy can be older than one
   * the site has read since (payment.created, sent while the payment was still processing).
   */
  current?: boolean;
  /**
   * Zeffy has stopped the payment's subscription since this copy was taken, so the payment gives
   * no auto-renew, whatever the copy says. For Process again on the review list
   * (lib/zeffy/review-actions.ts): once a member cancels a renewal, Zeffy marks every payment of
   * the subscription Stopped, the one that paid included, and these rules read only "succeeded" as
   * paid, so it applies the copy from when the payment went through.
   */
  renewalStopped?: boolean;
}

export type PaymentResult =
  | { outcome: "ignored"; why: string }
  | { outcome: "flagged" | "already_flagged"; reason: ReviewReason; profileId: string | null }
  /**
   * Nothing changed: a staff member applied the payment to the member its flag names
   * (RecordOptions.formerAddressOf), and someone else signs in with the buyer's address now.
   */
  | { outcome: "address_taken" }
  | {
      outcome: "applied" | "already_applied" | "linked";
      profileId: string;
      expiresAt: string | null;
      /** A new account was made for the buyer. */
      created: boolean;
      welcomeSent: boolean;
    };

/** How many times a payment is worked out again when the member's expiry keeps changing. */
const MAX_TRIES = 4;

/** How long a run that took a welcome email keeps it before another run may send it instead. */
export const WELCOME_LEASE_SECONDS = 120;

const nameOrNull = (name: string | null) => {
  const trimmed = name?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

/**
 * Applies a Zeffy payment to the member it's for, or puts it on the admin review list, or ignores
 * it (not a membership payment, or not paid). Safe to call any number of times for one payment.
 * Throws when the database or the welcome email fails, so the caller tries again later; a payment
 * applied before the failure stays applied, and only its welcome email is still due.
 */
export async function recordMembershipPayment(
  payment: MembershipPayment,
  deps: PaymentDeps,
  options: RecordOptions = {},
): Promise<PaymentResult> {
  const { store, clock = Date.now } = deps;
  const autoRenew = !options.renewalStopped && autoRenews(payment);
  const details = withoutAnswers(payment);
  /**
   * A Zeffy payment the site applied before still decides its member's auto-renew when it's their
   * latest, whatever its status: off once it no longer stands as paid or its subscription stopped.
   * That's how the site hears of a renewal cancelled in Zeffy, which marks the subscription's
   * payments Stopped. apply_zeffy_payment does the same for a payment that is still paid.
   */
  const followRenewal = async () => {
    if (!options.current) return;
    const followed = await store.followRenewal({
      zeffyPaymentId: payment.id,
      autoRenew,
      details,
    });
    if (followed.outcome === "changed" && followed.profileId !== null) {
      options.onChange?.(followed.profileId);
    }
  };

  const decision = decidePayment(payment);
  if (decision.action === "ignore") {
    if (decision.why === "not paid") await followRenewal();
    return { outcome: "ignored", why: decision.why };
  }

  const recorded = {
    zeffyPaymentId: payment.id,
    amountCents: payment.amount,
    currency: payment.currency.toLowerCase(),
    paidAt: paidAt(payment),
    details,
  };
  const flag = async (
    reason: FlagPayment["reason"],
    profileId: string | null,
    level: MembershipLevel | null,
  ): Promise<PaymentResult> => {
    const outcome = await store.flag({ ...recorded, reason, profileId, level });
    // A refund or a lost dispute leaves the membership to a person, but a payment applied before
    // still decides the member's auto-renew.
    await followRenewal();
    // A payment applied before isn't flagged unmapped or unmatched later: it stays as it is.
    if (outcome === "already_applied") return { outcome: "ignored", why: "applied before" };
    return { outcome, reason, profileId };
  };
  /** The one member with this email, for the review list, or null. */
  const onlyMember = async (email: string | null | undefined) => {
    const address = email?.trim();
    if (!address) return null;
    const members = await store.membersWithEmail(address);
    return members.length === 1 ? members[0].id : null;
  };
  /**
   * The member an unmapped rate's flag names: the one with this email or, when nobody signs in with
   * it now, the one who signed in with it before, as an unmatched flag names them. A payment
   * recorded in Zeffy by hand under that member's former address then keeps their check or cash
   * payment from going to Zeffy as well until it's processed (handRecordedOnReview), so Zeffy
   * doesn't get it twice and processing it links the two.
   */
  const unmappedRateMember = async (email: string) => {
    const members = await store.membersWithEmail(email);
    if (members.length > 0) return members.length === 1 ? members[0].id : null;
    const former = await store.membersWithFormerEmail(email);
    return former.length === 1 ? former[0].id : null;
  };

  if (decision.action === "flag") {
    const item = payment.items.find((each) => each.type === "ticket" && each.rate_id);
    const level =
      item?.rate_id && decision.reason !== "unmatched"
        ? await store.levelFor(payment.campaign_id, item.rate_id)
        : null;
    return flag(decision.reason, await onlyMember(payment.buyer.email), level);
  }

  /** The member a staff member applies the payment to (RecordOptions.formerAddressOf), or null. */
  const chosen = options.formerAddressOf ?? null;
  /**
   * Whether someone else signs in with the address: the flag was made while nobody did, and someone
   * has started to since (a family's shared address, say). The payment may be theirs now, and the
   * staff member checked it against the member the flag names alone. So it goes to nobody, and the
   * flag stays as it is, naming that member, for a person to sort out.
   */
  const takenOver = (members: MemberRecord[]) =>
    chosen !== null && members.some((member) => member.id !== chosen);
  // Before the level too: with the rate's mapping removed since, the payment would go back to the
  // list as an unmapped rate naming whoever signs in with the address now, and adding the rate back
  // would apply it to them.
  if (chosen !== null && takenOver(await store.membersWithEmail(decision.email))) {
    return { outcome: "address_taken" };
  }

  const level = await store.levelFor(decision.campaignId, decision.rateId);
  if (level === null) {
    return flag("unmapped_rate", await unmappedRateMember(decision.email), null);
  }

  let created = false;
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    let members: MemberRecord[] = await store.membersWithEmail(decision.email);
    /** The address the member signs in with, for the welcome email. */
    let memberEmail = decision.email;
    // On every try: someone may have started to sign in with the address since the last one.
    if (takenOver(members)) return { outcome: "address_taken" };
    if (members.length === 0) {
      // Nobody signs in with the address now. A member who did before changed it, and Zeffy may
      // still send their payments under it: its renewals keep the address typed at the first
      // checkout. Most likely theirs, but the address may be someone else's now (a family's, say),
      // so no account is made for it, and a person checks whose payment it is.
      const former = await store.membersWithFormerEmail(decision.email);
      const checked = former.find((each) => each.id === chosen);
      if (checked) {
        members = [checked];
        memberEmail = checked.email;
      } else if (former.length > 0 || chosen !== null) {
        // To the list, naming the member who signed in with it before when there's one. A staff
        // member's choice makes no account either: the member they chose isn't among those (any
        // more), so it goes back to the list as the rules find it now.
        return flag("unmatched", former.length === 1 ? former[0].id : null, level);
      } else {
        let made: string | null;
        try {
          made = await store.createMember(decision.email);
        } catch (error) {
          // No account can be made for this address, now or on any later try: a person looks at
          // it, so the webhook's event and the reconciliation's run can finish.
          if (error instanceof AddressRefusedError) return flag("unmatched", null, level);
          throw error;
        }
        // null: someone else made the account in the meantime (the reconciliation, say).
        if (made !== null) {
          created = true;
          options.onCreated?.({
            profileId: made,
            email: payment.buyer.email ?? decision.email,
            firstName: nameOrNull(payment.buyer.first_name),
            lastName: nameOrNull(payment.buyer.last_name),
          });
        }
        members = await store.membersWithEmail(decision.email);
      }
    }
    if (members.length !== 1) return flag("unmatched", null, level);

    const member = members[0];
    const result = await store.apply({
      ...recorded,
      profileId: member.id,
      expiresAtWas: member.expiresAt,
      periodEnd: membershipPeriodEnd({
        expiresAt: member.expiresAt === null ? null : new Date(member.expiresAt),
        paidAt: recorded.paidAt,
        currentPeriodEnd: currentPeriodEnd(payment),
      }),
      level,
      autoRenew,
      firstName: nameOrNull(payment.buyer.first_name),
      lastName: nameOrNull(payment.buyer.last_name),
      reviewedBy: options.reviewedBy ?? null,
    });
    if (result.outcome === "stale") continue;

    options.onChange?.(member.id);
    // Before the welcome email, which tells an Artist where they stand.
    let optedOut = false;
    const answer = level === "artist" ? directoryAnswer(payment) : null;
    if (answer === "unclear") {
      console.error(
        `The answer about the Artist Directory on payment ${payment.id} says neither yes nor no.`,
      );
    } else if (answer !== null) {
      optedOut = await store.recordDirectoryAnswer(payment.id, answer === "out");
    }
    let welcomeSent = false;
    // Two runs can reach this point for one payment at once (Zeffy sends payment.created and
    // payment.completed together, and payment.updated soon after), and both see the email due.
    // Only the run that takes it sends it: each email makes a new sign-in link, which ends the
    // link in the email before it, and Resend refuses a second email under the same idempotency
    // key.
    const claimedAt = new Date(clock());
    if (
      result.welcomeDue &&
      result.paymentId !== null &&
      result.expiresAt !== null &&
      (await store.claimWelcome(result.paymentId, claimedAt, WELCOME_LEASE_SECONDS))
    ) {
      try {
        await deps.sendWelcome({
          zeffyPaymentId: payment.id,
          email: memberEmail,
          firstName: nameOrNull(payment.buyer.first_name),
          level,
          expiresAt: result.expiresAt,
          autoRenew,
          optedOut,
        });
      } catch (error) {
        // The next try sends it; if this fails too, the claim runs out by itself.
        await store.releaseWelcome(result.paymentId, claimedAt).catch(() => undefined);
        throw error;
      }
      await store.welcomeSent(result.paymentId, new Date(clock()));
      welcomeSent = true;
    }
    return {
      outcome: result.outcome,
      profileId: member.id,
      expiresAt: result.expiresAt,
      created,
      welcomeSent,
    };
  }
  throw new Error(`The member's expiry kept changing while payment ${payment.id} was applied`);
}

// --- Webhook events -------------------------------------------------------------------------------

/** A webhook event as the store keeps it (zeffy_events). */
export interface StoredEvent {
  id: string;
  type: string;
  /** The event as Zeffy sent it: { id, type, version, dispatchedAt, data }. */
  payload: unknown;
  /** How many runs have taken it, this one included. */
  attempts: number;
}

/** The webhook's store (zeffy_events). lib/zeffy/payment-store.ts keeps it in Supabase. */
export interface ZeffyEventStore {
  /** Stores an event by its id; false when it was stored before (a retry). */
  save(event: { id: string; type: string; payload: unknown }): Promise<boolean>;
  /** Takes up to `limit` events that haven't been processed, for `leaseSeconds`. */
  claim(limit: number, leaseSeconds: number, maxAttempts: number): Promise<StoredEvent[]>;
  /**
   * Records how processing went: done (no error, or an error not worth retrying), or failed and to
   * be tried again (`retry`).
   */
  finish(id: string, result: { error?: string; retry?: boolean }): Promise<void>;
}

/** Reads a payment from Zeffy, unchecked: the client's getPaymentRecord (lib/zeffy/client.ts). */
export interface PaymentSource {
  getPaymentRecord(id: string): Promise<unknown>;
}

export interface EventDeps extends PaymentDeps {
  events: ZeffyEventStore;
  /** For the events that carry only a payment's id; null while ZEFFY_API_KEY isn't set. */
  zeffy: PaymentSource | null;
}

/** An event that will never process: retrying it would fail the same way. */
export class UnprocessableEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnprocessableEventError";
  }
}

/** A run takes an event for this long; one that stops halfway lets it go to the next run after. */
export const EVENT_LEASE_SECONDS = 120;
/** Zeffy retries a delivery up to 12 times; a stored event gets as many tries. */
export const MAX_EVENT_ATTEMPTS = 12;

/** Payment events with the full payment, and those with its id only (re-fetched). */
const FULL_PAYMENT_EVENTS = new Set(["payment.completed", "payment.created"]);
const PAYMENT_REFERENCE_EVENTS = new Set(["payment.updated", "payment.deleted"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readPayment(value: unknown, eventId: string): MembershipPayment {
  const parsed = parseMembershipPayment(value);
  if (!parsed.ok) {
    throw new UnprocessableEventError(
      `Zeffy event ${eventId} has a payment that can't be read (${parsed.problem})`,
    );
  }
  return parsed.payment;
}

/** Processes one stored webhook event. Throws when it should be tried again later. */
export async function processZeffyEvent(
  event: StoredEvent,
  deps: EventDeps,
  options: RecordOptions = {},
): Promise<PaymentResult | { outcome: "deleted"; recorded: boolean }> {
  const data = isRecord(event.payload) ? event.payload.data : undefined;

  if (FULL_PAYMENT_EVENTS.has(event.type)) {
    return recordMembershipPayment(readPayment(data, event.id), deps, options);
  }

  if (PAYMENT_REFERENCE_EVENTS.has(event.type)) {
    const id = isRecord(data) && typeof data.id === "string" && data.id !== "" ? data.id : null;
    if (id === null) {
      throw new UnprocessableEventError(`Zeffy event ${event.id} names no payment`);
    }
    if (deps.zeffy === null) {
      // Kept for a later run: the event waits until the key is set (or its tries run out).
      throw new Error(
        `Zeffy event ${event.id} needs payment ${id} from Zeffy, and ZEFFY_API_KEY isn't set`,
      );
    }
    const record = await deps.zeffy.getPaymentRecord(id);
    if (record === null) {
      // Zeffy deletes only payments recorded by hand or imported. If the site recorded it, it goes
      // to the review list; access isn't removed automatically.
      return { outcome: "deleted", recorded: await deps.store.flagDeleted(id) };
    }
    return recordMembershipPayment(readPayment(record, event.id), deps, {
      ...options,
      current: true,
    });
  }

  // contact.* and anything Zeffy adds later: nothing for memberships.
  return { outcome: "ignored", why: `a ${event.type} event` };
}

export interface EventRunSummary {
  processed: number;
  failed: number;
  /** The members whose profile changed, for the MailerLite sync. */
  changedProfiles: string[];
  /** What went wrong, for the logs: event, payment and profile ids, never addresses. */
  errors: string[];
}

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Processes the stored webhook events that haven't been processed, oldest first: up to `limit` of
 * them, starting none after `deadline` (milliseconds since 1970). `onCreated` hears of each member
 * whose account a payment made (kept out of the summary, which goes to the logs and holds no
 * addresses). Never throws.
 */
export async function processZeffyEvents(
  deps: EventDeps,
  {
    limit,
    deadline = Number.POSITIVE_INFINITY,
    onCreated,
  }: { limit: number; deadline?: number; onCreated?: (member: NewMember) => void },
): Promise<EventRunSummary> {
  const { clock = Date.now } = deps;
  const summary: EventRunSummary = { processed: 0, failed: 0, changedProfiles: [], errors: [] };
  const changed = new Set<string>();

  let events: StoredEvent[];
  try {
    events = await deps.events.claim(limit, EVENT_LEASE_SECONDS, MAX_EVENT_ATTEMPTS);
  } catch (error) {
    summary.errors.push(`Taking the stored Zeffy events failed: ${describeError(error)}`);
    return summary;
  }

  for (const event of events) {
    // The rest keep their lease until it runs out, then the next run takes them.
    if (clock() > deadline) break;
    try {
      await processZeffyEvent(event, deps, {
        onChange: (id) => changed.add(id),
        onCreated,
      });
      await deps.events.finish(event.id, {});
      summary.processed += 1;
    } catch (error) {
      summary.failed += 1;
      const message = describeError(error);
      summary.errors.push(`Zeffy event ${event.id} (${event.type}): ${message}`);
      try {
        await deps.events.finish(event.id, {
          error: message,
          retry: !(error instanceof UnprocessableEventError),
        });
      } catch (finishError) {
        summary.errors.push(
          `Recording the failure of Zeffy event ${event.id} failed: ${describeError(finishError)}`,
        );
      }
    }
  }
  summary.changedProfiles = [...changed];
  return summary;
}
