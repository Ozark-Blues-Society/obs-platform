// @vitest-environment node
// The processing rules with a stand-in for the database that behaves like
// supabase/migrations/20261129223846_zeffy_payments.sql's functions (supabase/tests/payments_test.sql
// tests those). e2e/zeffy-webhook.spec.ts runs the whole thing against the local stack.
import { describe, expect, it, vi } from "vitest";
import type { MembershipLevel } from "@/sanity/schemas/options";
import {
  disputedMembershipPayment,
  donationPayment,
  offlineMembershipPayment,
  recurringMembershipPayment,
  refundedMembershipPayment,
  sponsorCampaign,
  ticketPayment,
} from "./fixtures";
import { artistAnswering, paymentReference, zeffyEvent } from "./webhook-fixtures";
import { MEMBERSHIP_CAMPAIGN_ID, sponsorTierMapping, ZEFFY_LEVEL_MAPPING } from "./level-mapping";
import { parseMembershipPayment, type MembershipPayment } from "./membership";
import {
  AddressRefusedError,
  EVENT_LEASE_SECONDS,
  MAX_EVENT_ATTEMPTS,
  processZeffyEvent,
  processZeffyEvents,
  recordMembershipPayment,
  UnprocessableEventError,
  WELCOME_LEASE_SECONDS,
  type ApplyPayment,
  type ApplyResult,
  type EventDeps,
  type FlagPayment,
  type FollowRenewal,
  type FollowedRenewal,
  type PaymentStore,
  type StoredEvent,
  type WelcomeEmail,
  type ZeffyEventStore,
} from "./payments";

const read = (payment: unknown): MembershipPayment => {
  const parsed = parseMembershipPayment(payment);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.payment;
};

const jesse = read(recurringMembershipPayment);
const JESSE_ID = "00000000-0000-4000-8100-000000000001";

type Member = {
  id: string;
  email: string;
  expiresAt: string | null;
  joinedAt: string | null;
  autoRenew?: boolean;
  /** Addresses they signed in with before (email_address_changes). */
  formerEmails?: string[];
};
type Recorded = {
  id: string;
  applied: boolean;
  reason: FlagPayment["reason"] | "deleted" | null;
  profileId: string | null;
  level: MembershipLevel | null;
  welcomeDue: boolean;
  /** When a run took the welcome email (welcome_sent_at while it's still due), in milliseconds. */
  welcomeClaimedAt: number | null;
  /** When it was paid, in milliseconds, once applied. */
  paidAt?: number;
};

/**
 * A database stand-in with the functions' rules: once per payment, compare-and-set, one flag, and
 * auto-renew from the member's latest applied payment.
 */
class FakeStore implements PaymentStore {
  levels = new Map(ZEFFY_LEVEL_MAPPING.map((m) => [`${m.campaignId}/${m.rateId}`, m.level]));
  members: Member[] = [];
  payments = new Map<string, Recorded>();
  applied: ApplyPayment[] = [];
  flagged: FlagPayment[] = [];
  followed: FollowRenewal[] = [];
  created: string[] = [];
  welcomes: string[] = [];
  calls: string[] = [];
  /** Before the next n applies, another payment moves the member's expiry on a year. */
  interferences = 0;
  interfered = 0;
  /** createMember finds the account made by someone else in the meantime. */
  raceOnCreate = false;
  /** createMember fails with this (the database, say). */
  createFails: Error | null = null;
  /** Each member's choice about the Artist Directory, and when they made it, in milliseconds. */
  directory = new Map<string, { optedOut: boolean; asOf: number }>();

  async levelFor(campaignId: string, rateId: string) {
    this.calls.push("levelFor");
    return this.levels.get(`${campaignId}/${rateId}`) ?? null;
  }
  async membersWithEmail(email: string) {
    this.calls.push("membersWithEmail");
    return this.members
      .filter((member) => member.email.toLowerCase() === email.toLowerCase())
      .map(({ id, expiresAt }) => ({ id, expiresAt }));
  }
  /** Like members_with_former_email: signed in with it before, and don't now. */
  async membersWithFormerEmail(email: string) {
    this.calls.push("membersWithFormerEmail");
    const address = email.trim().toLowerCase();
    return this.members
      .filter(
        (member) =>
          (member.formerEmails ?? []).some((former) => former.toLowerCase() === address) &&
          member.email.toLowerCase() !== address,
      )
      .map(({ id, expiresAt, email: current }) => ({ id, expiresAt, email: current }));
  }
  async createMember(email: string) {
    this.calls.push("createMember");
    if (this.createFails) throw this.createFails;
    // Like Supabase Auth's format check: no accents, spaces, quotes or trailing dot.
    if (/[^\x21-\x7e]|"|\.$/.test(email)) {
      throw new AddressRefusedError(
        "Supabase Auth refused the buyer's address (validation_failed)",
      );
    }
    const id = `00000000-0000-4000-8100-0000000009${String(this.members.length).padStart(2, "0")}`;
    this.members.push({ id, email: email.toLowerCase(), expiresAt: null, joinedAt: null });
    if (this.raceOnCreate) return null;
    this.created.push(email);
    return id;
  }
  async apply(payment: ApplyPayment): Promise<ApplyResult> {
    this.calls.push("apply");
    this.applied.push(payment);
    const member = this.members.find((each) => each.id === payment.profileId)!;
    const recorded = this.payments.get(payment.zeffyPaymentId);
    if (recorded?.applied) {
      if (recorded.profileId === payment.profileId && this.latest(payment.zeffyPaymentId)) {
        member.autoRenew = payment.autoRenew;
      }
      return {
        outcome: "already_applied" as const,
        paymentId: recorded.id,
        expiresAt: member.expiresAt,
        welcomeDue: recorded.welcomeDue,
      };
    }
    if (this.interferences > 0) {
      this.interferences -= 1;
      this.interfered += 1;
      member.expiresAt = `2031-01-0${this.interfered}T12:00:00.123456+00:00`;
      member.joinedAt ??= "2030-01-01T12:00:00+00:00";
    }
    if (member.expiresAt !== payment.expiresAtWas) {
      return {
        outcome: "stale" as const,
        paymentId: null,
        expiresAt: member.expiresAt,
        welcomeDue: false,
      };
    }
    const first = member.joinedAt === null;
    member.expiresAt = payment.periodEnd.toISOString();
    member.joinedAt ??= payment.paidAt.toISOString();
    const id = recorded?.id ?? `payment-row-${this.payments.size + 1}`;
    this.payments.set(payment.zeffyPaymentId, {
      id,
      applied: true,
      reason: recorded?.reason ?? null,
      profileId: member.id,
      level: payment.level,
      welcomeDue: first,
      welcomeClaimedAt: null,
      paidAt: payment.paidAt.getTime(),
    });
    if (this.latest(payment.zeffyPaymentId)) member.autoRenew = payment.autoRenew;
    return {
      outcome: "applied" as const,
      paymentId: id,
      expiresAt: member.expiresAt,
      welcomeDue: first,
    };
  }
  async flag(payment: FlagPayment) {
    this.calls.push("flag");
    this.flagged.push(payment);
    const recorded = this.payments.get(payment.zeffyPaymentId);
    if (!recorded) {
      this.payments.set(payment.zeffyPaymentId, {
        id: `payment-row-${this.payments.size + 1}`,
        applied: false,
        reason: payment.reason,
        profileId: payment.profileId,
        level: payment.level,
        welcomeDue: false,
        welcomeClaimedAt: null,
      });
      return "flagged" as const;
    }
    if (
      recorded.applied &&
      (payment.reason === "unmapped_rate" || payment.reason === "unmatched")
    ) {
      return "already_applied" as const;
    }
    if (recorded.reason === payment.reason) return "already_flagged" as const;
    recorded.reason = payment.reason;
    return "flagged" as const;
  }
  /** apply_zeffy_payment's v_latest: no payment applied to the same member was paid later. */
  latest(zeffyPaymentId: string) {
    const recorded = this.payments.get(zeffyPaymentId)!;
    return ![...this.payments].some(
      ([id, other]) =>
        id !== zeffyPaymentId &&
        other.applied &&
        other.profileId === recorded.profileId &&
        (other.paidAt ?? 0) > (recorded.paidAt ?? 0),
    );
  }
  /** Like follow_zeffy_renewal: only a payment applied before, only the member's latest. */
  async followRenewal(payment: FollowRenewal): Promise<FollowedRenewal> {
    this.calls.push("followRenewal");
    this.followed.push(payment);
    const recorded = this.payments.get(payment.zeffyPaymentId);
    const member = this.members.find((each) => each.id === recorded?.profileId);
    if (!recorded?.applied || !member) return { outcome: "not_applied", profileId: null };
    if (this.latest(payment.zeffyPaymentId) && (member.autoRenew ?? false) !== payment.autoRenew) {
      member.autoRenew = payment.autoRenew;
      return { outcome: "changed", profileId: member.id };
    }
    return { outcome: "unchanged", profileId: member.id };
  }
  async flagDeleted(zeffyPaymentId: string) {
    this.calls.push("flagDeleted");
    const recorded = this.payments.get(zeffyPaymentId);
    if (!recorded) return false;
    recorded.reason = "deleted";
    return true;
  }
  /** Like record_artist_directory_answer: as of an applied payment, unless they've chosen since. */
  async recordDirectoryAnswer(zeffyPaymentId: string, optedOut: boolean) {
    this.calls.push("recordDirectoryAnswer");
    const { applied, profileId, paidAt: asOf = 0 } = this.payments.get(zeffyPaymentId)!;
    if (!applied || profileId === null) return false;
    const chosen = this.directory.get(profileId);
    if (!chosen || chosen.asOf <= asOf) this.directory.set(profileId, { optedOut, asOf });
    return this.directory.get(profileId)!.optedOut;
  }
  /** The payment row with this id. */
  row(paymentId: string) {
    return [...this.payments.values()].find((recorded) => recorded.id === paymentId);
  }
  /** Like claimWelcome's UPDATE: due, and no claim newer than the lease. */
  async claimWelcome(paymentId: string, at: Date, leaseSeconds: number) {
    this.calls.push("claimWelcome");
    const recorded = this.row(paymentId);
    if (!recorded?.welcomeDue) return false;
    const held = recorded.welcomeClaimedAt;
    if (held !== null && held >= at.getTime() - leaseSeconds * 1000) return false;
    recorded.welcomeClaimedAt = at.getTime();
    return true;
  }
  async releaseWelcome(paymentId: string, claimedAt: Date) {
    this.calls.push("releaseWelcome");
    const recorded = this.row(paymentId);
    if (recorded?.welcomeDue && recorded.welcomeClaimedAt === claimedAt.getTime()) {
      recorded.welcomeClaimedAt = null;
    }
  }
  async welcomeSent(paymentId: string) {
    this.calls.push("welcomeSent");
    this.welcomes.push(paymentId);
    for (const recorded of this.payments.values()) {
      if (recorded.id === paymentId) recorded.welcomeDue = false;
    }
  }
}

function setup() {
  const store = new FakeStore();
  const sent: WelcomeEmail[] = [];
  const sendWelcome = vi.fn(async (email: WelcomeEmail) => {
    sent.push(email);
  });
  return { store, sent, sendWelcome, deps: { store, sendWelcome, clock: () => 1_795_990_851_000 } };
}

describe("recordMembershipPayment", () => {
  it("makes an account for a new member, applies the payment and sends the welcome email", async () => {
    const { store, sent, deps } = setup();
    const changed: string[] = [];

    const result = await recordMembershipPayment(jesse, deps, {
      onChange: (id) => changed.push(id),
    });

    expect(store.created).toEqual(["jesse.carter@example.com"]);
    const member = store.members[0];
    expect(result).toEqual({
      outcome: "applied",
      profileId: member.id,
      expiresAt: "2027-11-20T17:30:00.000Z",
      created: true,
      welcomeSent: true,
    });
    expect(store.applied).toEqual([
      {
        zeffyPaymentId: recurringMembershipPayment.id,
        profileId: member.id,
        expiresAtWas: null,
        // The subscription's period end, a year on.
        periodEnd: new Date(recurringMembershipPayment.recurring!.current_period_end! * 1000),
        level: "individual",
        autoRenew: true,
        amountCents: 3000,
        currency: "usd",
        paidAt: new Date(recurringMembershipPayment.created * 1000),
        firstName: "Jesse",
        lastName: "Carter",
        details: jesse,
        reviewedBy: null,
      },
    ]);
    expect(sent).toEqual([
      {
        zeffyPaymentId: recurringMembershipPayment.id,
        email: "jesse.carter@example.com",
        firstName: "Jesse",
        level: "individual",
        expiresAt: "2027-11-20T17:30:00.000Z",
        autoRenew: true,
        optedOut: false,
      },
    ]);
    expect(store.welcomes).toEqual(["payment-row-1"]);
    expect(changed).toEqual([member.id]);
  });

  it("finds the member by email whatever its case, and keeps their anniversary on an early renewal", async () => {
    const { store, sent, deps } = setup();
    store.members.push({
      id: JESSE_ID,
      email: "Jesse.Carter@Example.com",
      expiresAt: "2026-12-14T16:00:00+00:00",
      joinedAt: "2025-12-14T16:00:00+00:00",
    });
    const renewal = { ...jesse, recurring: null };

    const result = await recordMembershipPayment(renewal, deps);

    expect(store.calls).not.toContain("createMember");
    expect(store.applied[0]).toMatchObject({
      profileId: JESSE_ID,
      expiresAtWas: "2026-12-14T16:00:00+00:00",
      periodEnd: new Date("2027-12-14T16:00:00Z"),
      autoRenew: false,
    });
    expect(result).toMatchObject({ outcome: "applied", created: false, welcomeSent: false });
    expect(sent).toEqual([]);
  });

  it("applies a payment once, however often it comes", async () => {
    const { store, sent, deps } = setup();
    await recordMembershipPayment(jesse, deps);
    const again = await recordMembershipPayment(jesse, deps);

    expect(again).toMatchObject({ outcome: "already_applied", welcomeSent: false, created: false });
    expect(store.created).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it("says so when apply_zeffy_payment linked the payment to the member's waiting check", async () => {
    const { store, sent, deps } = setup();
    const expiresAt = "2028-06-01T15:00:00+00:00";
    store.members.push({
      id: JESSE_ID,
      email: "jesse.carter@example.com",
      expiresAt,
      joinedAt: "2025-06-01T15:00:00+00:00",
    });
    // A payment on the review list, recorded in Zeffy by hand for a check the member's page was
    // waiting to write there (supabase/tests/offline_payments_test.sql).
    vi.spyOn(store, "apply").mockResolvedValueOnce({
      outcome: "linked",
      paymentId: "check-row",
      expiresAt,
      welcomeDue: false,
    });

    const result = await recordMembershipPayment(jesse, deps, { reviewedBy: "staff-1" });

    expect(result).toEqual({
      outcome: "linked",
      profileId: JESSE_ID,
      expiresAt,
      created: false,
      welcomeSent: false,
    });
    expect(sent).toEqual([]);
  });

  it("works the expiry out again when another payment moved it in the meantime", async () => {
    const { store, deps } = setup();
    store.members.push({
      id: JESSE_ID,
      email: "jesse.carter@example.com",
      expiresAt: null,
      joinedAt: null,
    });
    store.interferences = 1;

    const result = await recordMembershipPayment({ ...jesse, recurring: null }, deps);

    expect(store.applied.map((each) => each.expiresAtWas)).toEqual([
      null,
      "2031-01-01T12:00:00.123456+00:00",
    ]);
    expect(store.applied[1].periodEnd).toEqual(new Date("2032-01-01T12:00:00.123Z"));
    expect(result).toMatchObject({ outcome: "applied", welcomeSent: false });
  });

  it("gives up, so the event is tried again later, when the expiry keeps changing", async () => {
    const { store, deps } = setup();
    store.members.push({
      id: JESSE_ID,
      email: "jesse.carter@example.com",
      expiresAt: null,
      joinedAt: null,
    });
    store.interferences = Number.POSITIVE_INFINITY;
    await expect(recordMembershipPayment(jesse, deps)).rejects.toThrow(
      `The member's expiry kept changing while payment ${jesse.id} was applied`,
    );
    expect(store.applied).toHaveLength(4);
  });

  it("uses the account someone else made in the meantime", async () => {
    const { store, deps } = setup();
    store.raceOnCreate = true;
    const onCreated = vi.fn();
    const result = await recordMembershipPayment(jesse, deps, { onCreated });
    expect(result).toMatchObject({ outcome: "applied", created: false, welcomeSent: true });
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("tells the caller about an account it made, with the address as Zeffy has it", async () => {
    const { store, deps } = setup();
    const onCreated = vi.fn();
    const shouting = {
      ...jesse,
      buyer: { ...jesse.buyer, email: "Jesse.Carter@Example.com", last_name: " " },
    };

    await recordMembershipPayment(shouting, deps, { onCreated });

    expect(onCreated.mock.calls).toEqual([
      [
        {
          profileId: store.members[0].id,
          email: "Jesse.Carter@Example.com",
          firstName: "Jesse",
          lastName: null,
        },
      ],
    ]);
    // A member who has an account already isn't new.
    onCreated.mockClear();
    await recordMembershipPayment({ ...jesse, id: "a-second-payment" }, deps, { onCreated });
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("sends a rate missing from the mapping to the review list, changing nothing", async () => {
    const { store, sent, deps } = setup();
    store.levels.clear();
    store.members.push({
      id: JESSE_ID,
      email: "jesse.carter@example.com",
      expiresAt: null,
      joinedAt: null,
    });

    const result = await recordMembershipPayment(jesse, deps);

    expect(result).toEqual({ outcome: "flagged", reason: "unmapped_rate", profileId: JESSE_ID });
    expect(store.flagged[0]).toMatchObject({
      reason: "unmapped_rate",
      profileId: JESSE_ID,
      level: null,
    });
    expect(store.calls).not.toContain("apply");
    expect(sent).toEqual([]);
  });

  it("sends a sponsor's payment to the review list until the sponsors' campaign is in the mapping, then applies it as Sponsor", async () => {
    // Decision 0026: sponsors pay on a campaign of their own, whose ids are pending, so the
    // Society's mapping has none of its rates yet.
    const { store, deps } = setup();
    const curtis = { id: "00000000-0000-4000-8100-000000000031", email: "curtis.bell@example.com" };
    store.members.push({ ...curtis, expiresAt: null, joinedAt: null });
    // The fixtures' Sponsor payment, on the sponsors' stand-in campaign, as if paid online.
    const sponsor = read({ ...offlineMembershipPayment, type: "online" });
    expect(sponsor.campaign_id).toBe(sponsorCampaign.id);

    expect(await recordMembershipPayment(sponsor, deps)).toEqual({
      outcome: "flagged",
      reason: "unmapped_rate",
      profileId: curtis.id,
    });
    expect(store.calls).not.toContain("apply");

    // Once they arrive, every tier's rate buys Sponsor.
    const tiers = sponsorTierMapping({
      campaignId: sponsorCampaign.id,
      rateIds: sponsorCampaign.rates.map((rate) => rate.id),
    });
    for (const m of tiers) store.levels.set(`${m.campaignId}/${m.rateId}`, m.level);
    const renewal = { ...sponsor, id: "a-later-sponsor-payment" };
    expect(await recordMembershipPayment(renewal, deps)).toMatchObject({
      outcome: "applied",
      profileId: curtis.id,
    });
    expect(store.applied).toEqual([expect.objectContaining({ level: "sponsor" })]);
  });

  it("makes no account for a payment it can't apply", async () => {
    const { store, deps } = setup();
    store.levels.clear();
    const result = await recordMembershipPayment(jesse, deps);
    expect(result).toEqual({ outcome: "flagged", reason: "unmapped_rate", profileId: null });
    expect(store.calls).not.toContain("createMember");
    for (const payment of [refundedMembershipPayment, disputedMembershipPayment]) {
      await recordMembershipPayment(read(payment), deps);
    }
    expect(store.calls).not.toContain("createMember");
  });

  it("flags a full refund and a lost dispute, with the level and member it knows", async () => {
    const { store, deps } = setup();
    const marcus = "00000000-0000-4000-8100-000000000002";
    store.members.push({
      id: marcus,
      email: "marcus.lane@example.com",
      expiresAt: null,
      joinedAt: null,
    });

    expect(await recordMembershipPayment(read(refundedMembershipPayment), deps)).toEqual({
      outcome: "flagged",
      reason: "refunded",
      profileId: marcus,
    });
    expect(await recordMembershipPayment(read(disputedMembershipPayment), deps)).toEqual({
      outcome: "flagged",
      reason: "dispute_lost",
      profileId: null,
    });
    expect(store.flagged.map(({ reason, level }) => ({ reason, level }))).toEqual([
      { reason: "refunded", level: "artist" },
      { reason: "dispute_lost", level: "individual" },
    ]);
    expect(store.calls).not.toContain("apply");
  });

  it("flags a refund on a payment it applied before, leaving the membership to a person", async () => {
    const { store, deps } = setup();
    await recordMembershipPayment(jesse, deps);
    const refunded = { ...jesse, refund_status: "full" };

    expect(await recordMembershipPayment(refunded, deps)).toMatchObject({
      outcome: "flagged",
      reason: "refunded",
    });
    expect(store.payments.get(jesse.id)).toMatchObject({ applied: true, reason: "refunded" });
    expect(await recordMembershipPayment(refunded, deps)).toMatchObject({
      outcome: "already_flagged",
    });
  });

  it("flags a payment as unmatched when two members share the email", async () => {
    const { store, deps } = setup();
    store.members.push(
      { id: "a", email: "jesse.carter@example.com", expiresAt: null, joinedAt: null },
      { id: "b", email: "JESSE.CARTER@example.com", expiresAt: null, joinedAt: null },
    );
    expect(await recordMembershipPayment(jesse, deps)).toEqual({
      outcome: "flagged",
      reason: "unmatched",
      profileId: null,
    });
    expect(store.flagged[0].level).toBe("individual");
  });

  it("flags a payment whose buyer address Supabase Auth refuses as unmatched, with its level", async () => {
    const { store, sent, deps } = setup();
    const refused = { ...jesse, buyer: { ...jesse.buyer, email: "josé.carter@example.com" } };

    expect(await recordMembershipPayment(refused, deps)).toEqual({
      outcome: "flagged",
      reason: "unmatched",
      profileId: null,
    });
    expect(store.flagged).toEqual([
      expect.objectContaining({ reason: "unmatched", profileId: null, level: "individual" }),
    ]);
    expect(store.calls).not.toContain("apply");
    expect(sent).toEqual([]);
    // Every later try (the reconciliation, Process again) finds it on the list.
    expect(await recordMembershipPayment(refused, deps)).toEqual({
      outcome: "already_flagged",
      reason: "unmatched",
      profileId: null,
    });
  });

  describe("a buyer address a member signed in with before", () => {
    const PAT_ID = "00000000-0000-4000-8100-000000000003";
    const STAFF_ID = "00000000-0000-4000-8100-000000000004";
    /** A member who signed in with Jesse's checkout address, then changed it. */
    const pat = (changes: Partial<Member> = {}): Member => ({
      id: PAT_ID,
      email: "pat.new@example.com",
      formerEmails: ["Jesse.Carter@Example.com"],
      expiresAt: "2026-12-14T16:00:00+00:00",
      joinedAt: "2025-12-14T16:00:00+00:00",
      ...changes,
    });
    /** A renewal with no subscription: a year on from the member's expiry. */
    const renewal = { ...jesse, recurring: null };

    it("makes no account for it: the payment goes to the review list, naming that member", async () => {
      const { store, sent, deps } = setup();
      store.members.push(pat());
      const onCreated = vi.fn();

      expect(await recordMembershipPayment(jesse, deps, { onCreated })).toEqual({
        outcome: "flagged",
        reason: "unmatched",
        profileId: PAT_ID,
      });
      expect(store.flagged).toEqual([
        expect.objectContaining({ reason: "unmatched", profileId: PAT_ID, level: "individual" }),
      ]);
      expect(store.calls).not.toContain("createMember");
      expect(store.calls).not.toContain("apply");
      expect(store.members).toHaveLength(1);
      expect(sent).toEqual([]);
      expect(onCreated).not.toHaveBeenCalled();
      // Every later try (payment.updated, the reconciliation) finds it on the list.
      expect(await recordMembershipPayment(jesse, deps)).toEqual({
        outcome: "already_flagged",
        reason: "unmatched",
        profileId: PAT_ID,
      });
      expect(store.calls).not.toContain("createMember");
    });

    it("names nobody when more than one member signed in with it before", async () => {
      const { store, deps } = setup();
      store.members.push(pat(), {
        id: "00000000-0000-4000-8100-000000000005",
        email: "quinn.new@example.com",
        formerEmails: ["jesse.carter@example.com"],
        expiresAt: null,
        joinedAt: null,
      });
      expect(await recordMembershipPayment(jesse, deps)).toEqual({
        outcome: "flagged",
        reason: "unmatched",
        profileId: null,
      });
      expect(store.calls).not.toContain("createMember");
    });

    it("names that member on an unmapped rate's flag too", async () => {
      // A check recorded in Zeffy by hand under the member's former address, at a rate the level
      // mapping doesn't have: the flag names them, as an unmatched one does, so the website holds
      // their check back from Zeffy (handRecordedOnReview) until this one is processed.
      const { store, sent, deps } = setup();
      store.levels.clear();
      store.members.push(pat());

      expect(await recordMembershipPayment(renewal, deps)).toEqual({
        outcome: "flagged",
        reason: "unmapped_rate",
        profileId: PAT_ID,
      });
      expect(store.flagged).toEqual([
        expect.objectContaining({ reason: "unmapped_rate", profileId: PAT_ID, level: null }),
      ]);
      expect(store.calls).not.toContain("createMember");
      expect(store.calls).not.toContain("apply");
      expect(sent).toEqual([]);

      // Whoever signs in with the address now comes first, as before.
      const { store: taken, deps: takenDeps } = setup();
      taken.levels.clear();
      taken.members.push(pat(), {
        id: JESSE_ID,
        email: "jesse.carter@example.com",
        expiresAt: null,
        joinedAt: null,
      });
      expect(await recordMembershipPayment(renewal, takenDeps)).toEqual({
        outcome: "flagged",
        reason: "unmapped_rate",
        profileId: JESSE_ID,
      });
    });

    it("names nobody on an unmapped rate's flag when two members had the address, or two have it", async () => {
      const QUINN_ID = "00000000-0000-4000-8100-000000000005";
      const quinn = (changes: Partial<Member>): Member => ({
        id: QUINN_ID,
        email: "quinn.new@example.com",
        expiresAt: null,
        joinedAt: null,
        ...changes,
      });
      const twoHadIt = setup();
      twoHadIt.store.levels.clear();
      twoHadIt.store.members.push(pat(), quinn({ formerEmails: ["jesse.carter@example.com"] }));
      expect(await recordMembershipPayment(renewal, twoHadIt.deps)).toEqual({
        outcome: "flagged",
        reason: "unmapped_rate",
        profileId: null,
      });

      // Two accounts with the address now: nobody, even though only Pat had it before.
      const twoHaveIt = setup();
      twoHaveIt.store.levels.clear();
      twoHaveIt.store.members.push(
        pat(),
        quinn({ email: "jesse.carter@example.com" }),
        quinn({ id: JESSE_ID, email: "Jesse.Carter@Example.com" }),
      );
      expect(await recordMembershipPayment(renewal, twoHaveIt.deps)).toEqual({
        outcome: "flagged",
        reason: "unmapped_rate",
        profileId: null,
      });
    });

    it("applies nothing, and leaves the flag as it is, once someone else signs in with the address", async () => {
      // Flagged for Pat while nobody signed in with the address. Jesse has started to since (a
      // family's shared address, say), so the payment may be Jesse's now, and the staff member
      // checked it against Pat alone.
      const { store, sent, deps } = setup();
      store.members.push(pat());
      await recordMembershipPayment(renewal, deps);
      store.members.push({
        id: JESSE_ID,
        email: "jesse.carter@example.com",
        expiresAt: null,
        joinedAt: "2025-12-14T16:00:00+00:00",
      });
      const members = structuredClone(store.members);
      const payments = structuredClone([...store.payments]);
      store.calls.length = 0;
      const onChange = vi.fn();
      const onCreated = vi.fn();

      expect(
        await recordMembershipPayment(renewal, deps, {
          reviewedBy: STAFF_ID,
          formerAddressOf: PAT_ID,
          onChange,
          onCreated,
          // Read from Zeffy just now, as Process again does where ZEFFY_API_KEY is set.
          current: true,
        }),
      ).toEqual({ outcome: "address_taken" });
      // Nothing written: no membership for either of them, no account, the flag still naming Pat.
      expect(store.calls).toEqual(["membersWithEmail"]);
      expect(store.members).toEqual(members);
      expect([...store.payments]).toEqual(payments);
      expect(store.payments.get(renewal.id)).toMatchObject({
        reason: "unmatched",
        profileId: PAT_ID,
      });
      expect(onChange).not.toHaveBeenCalled();
      expect(onCreated).not.toHaveBeenCalled();
      expect(sent).toEqual([]);

      // The same when Pat signs in with it again as well: two accounts have it.
      store.members[0].email = "jesse.carter@example.com";
      expect(await recordMembershipPayment(renewal, deps, { formerAddressOf: PAT_ID })).toEqual({
        outcome: "address_taken",
      });
      expect(store.applied).toEqual([]);
      // Once Jesse has moved on to another address, Pat signs in with it alone: it's applied to Pat.
      store.members[1].email = "jesse.next@example.com";
      expect(
        await recordMembershipPayment(renewal, deps, { formerAddressOf: PAT_ID }),
      ).toMatchObject({ outcome: "applied", profileId: PAT_ID });
    });

    it("applies it to that member alone, or to nobody, whoever else has the address now or had it", async () => {
      // Pat, Jesse and Quinn each sign in with the buyer's address now or don't, and signed in with
      // it before or didn't: all 64 ways, each with the staff member applying it to Pat.
      const QUINN_ID = "00000000-0000-4000-8100-000000000005";
      const address = "jesse.carter@example.com";
      const ways = [
        { now: true, before: true },
        { now: true, before: false },
        { now: false, before: true },
        { now: false, before: false },
      ];
      const member = (id: string, own: string, way: { now: boolean; before: boolean }) => ({
        id,
        email: way.now ? address : own,
        formerEmails: way.before ? [address.toUpperCase()] : [],
        expiresAt: "2026-12-14T16:00:00+00:00",
        joinedAt: "2025-12-14T16:00:00+00:00",
      });
      let tried = 0;
      for (const patWay of ways) {
        for (const jesseWay of ways) {
          for (const quinnWay of ways) {
            const { store, sent, deps } = setup();
            store.members.push(
              member(PAT_ID, "pat.new@example.com", patWay),
              member(JESSE_ID, "jesse.elsewhere@example.com", jesseWay),
              member(QUINN_ID, "quinn@example.com", quinnWay),
            );
            const way = JSON.stringify({ pat: patWay, jesse: jesseWay, quinn: quinnWay });

            const result = await recordMembershipPayment(renewal, deps, {
              reviewedBy: STAFF_ID,
              formerAddressOf: PAT_ID,
            });

            // Only ever to Pat, and never to an account made for the address.
            expect(
              store.applied.map(({ profileId }) => profileId),
              way,
            ).not.toContain(JESSE_ID);
            expect(
              store.applied.map(({ profileId }) => profileId),
              way,
            ).not.toContain(QUINN_ID);
            expect(store.calls, way).not.toContain("createMember");
            expect(store.members, way).toHaveLength(3);
            expect(sent, way).toEqual([]);
            if (jesseWay.now || quinnWay.now) {
              expect(result, way).toEqual({ outcome: "address_taken" });
              expect(store.calls, way).toEqual(["membersWithEmail"]);
            } else if (patWay.now || patWay.before) {
              expect(result, way).toMatchObject({ outcome: "applied", profileId: PAT_ID });
              expect(store.applied, way).toHaveLength(1);
            } else {
              expect(result, way).toMatchObject({ outcome: "flagged", reason: "unmatched" });
              expect(store.applied, way).toEqual([]);
            }
            tried += 1;
          }
        }
      }
      expect(tried).toBe(64);
    });

    it("applies nothing either when the rate isn't in the level mapping any more", async () => {
      // An unmapped rate's flag names whoever signs in with the address, and adding the rate back
      // would apply the payment to them, so the address is checked before the level.
      const { store, sent, deps } = setup();
      store.members.push(pat());
      await recordMembershipPayment(renewal, deps);
      store.members.push({
        id: JESSE_ID,
        email: "jesse.carter@example.com",
        expiresAt: null,
        joinedAt: "2025-12-14T16:00:00+00:00",
      });
      store.levels.clear();
      store.calls.length = 0;

      expect(
        await recordMembershipPayment(renewal, deps, {
          reviewedBy: STAFF_ID,
          formerAddressOf: PAT_ID,
        }),
      ).toEqual({ outcome: "address_taken" });
      expect(store.calls).toEqual(["membersWithEmail"]);
      expect(store.flagged).toHaveLength(1);
      expect(store.payments.get(renewal.id)).toMatchObject({
        applied: false,
        reason: "unmatched",
        profileId: PAT_ID,
      });
      expect(sent).toEqual([]);
    });

    it("applies nothing when someone starts to sign in with the address while it's being applied", async () => {
      // Another payment moves Pat's expiry on just before the apply, so it's tried again, and Jesse
      // has started to sign in with the address in the meantime.
      const { store, sent, deps } = setup();
      store.members.push(pat());
      await recordMembershipPayment(renewal, deps);
      store.interferences = 1;
      const apply = store.apply.bind(store);
      store.apply = async (payment) => {
        const result = await apply(payment);
        if (result.outcome === "stale") {
          store.members.push({
            id: JESSE_ID,
            email: "jesse.carter@example.com",
            expiresAt: null,
            joinedAt: "2025-12-14T16:00:00+00:00",
          });
        }
        return result;
      };

      expect(
        await recordMembershipPayment(renewal, deps, {
          reviewedBy: STAFF_ID,
          formerAddressOf: PAT_ID,
        }),
      ).toEqual({ outcome: "address_taken" });
      // Only the try that found Pat's expiry changed: nothing applied to anyone.
      expect(store.applied.map(({ profileId }) => profileId)).toEqual([PAT_ID]);
      expect(store.payments.get(renewal.id)).toMatchObject({
        applied: false,
        reason: "unmatched",
        profileId: PAT_ID,
      });
      expect(sent).toEqual([]);
    });

    it("leaves a payment it applied before alone when Zeffy sends it again after the change", async () => {
      // The member paid with the address, then changed it; payment.updated, or the reconciliation
      // on the next nights, reads the payment again.
      const { store, sent, deps } = setup();
      await recordMembershipPayment(jesse, deps);
      const [member] = store.members;
      member.formerEmails = [member.email];
      member.email = "pat.new@example.com";
      sent.length = 0;

      expect(await recordMembershipPayment(jesse, deps, { current: true })).toEqual({
        outcome: "ignored",
        why: "applied before",
      });
      expect(store.members).toHaveLength(1);
      expect(store.created).toHaveLength(1);
      expect(sent).toEqual([]);
      // It still decides the member's auto-renew, by the payment's own row.
      expect(store.followed).toHaveLength(1);
    });

    it("applies it to that member once a staff member has checked it's theirs", async () => {
      const { store, sent, deps } = setup();
      store.members.push(pat());
      await recordMembershipPayment(renewal, deps);
      const changed: string[] = [];

      const result = await recordMembershipPayment(renewal, deps, {
        reviewedBy: STAFF_ID,
        formerAddressOf: PAT_ID,
        onChange: (id) => changed.push(id),
      });

      expect(result).toEqual({
        outcome: "applied",
        profileId: PAT_ID,
        expiresAt: "2027-12-14T16:00:00.000Z",
        created: false,
        welcomeSent: false,
      });
      expect(store.applied).toEqual([
        expect.objectContaining({
          profileId: PAT_ID,
          expiresAtWas: "2026-12-14T16:00:00+00:00",
          periodEnd: new Date("2027-12-14T16:00:00Z"),
          level: "individual",
          reviewedBy: STAFF_ID,
        }),
      ]);
      expect(store.calls).not.toContain("createMember");
      expect(changed).toEqual([PAT_ID]);
      expect(sent).toEqual([]);
    });

    it("sends a first membership's welcome email to the address the member signs in with now", async () => {
      const { store, sent, deps } = setup();
      store.members.push(pat({ expiresAt: null, joinedAt: null }));

      expect(await recordMembershipPayment(jesse, deps, { formerAddressOf: PAT_ID })).toMatchObject(
        { outcome: "applied", profileId: PAT_ID, welcomeSent: true },
      );
      expect(sent.map(({ email }) => email)).toEqual(["pat.new@example.com"]);
    });

    it("puts it back on the list as the rules find it when the member named didn't sign in with the address before", async () => {
      const { store, deps } = setup();
      store.members.push(pat());
      expect(await recordMembershipPayment(jesse, deps, { formerAddressOf: JESSE_ID })).toEqual({
        outcome: "flagged",
        reason: "unmatched",
        profileId: PAT_ID,
      });
      // With nobody who did, still no account for the address: a staff member chose a member.
      store.members[0].formerEmails = [];
      expect(
        await recordMembershipPayment({ ...jesse, id: "another-payment" }, deps, {
          formerAddressOf: PAT_ID,
        }),
      ).toEqual({ outcome: "flagged", reason: "unmatched", profileId: null });
      expect(store.calls).not.toContain("createMember");
      expect(store.applied).toEqual([]);
    });
  });

  it("still fails, to be tried again, when making the account fails another way", async () => {
    const { store, deps } = setup();
    store.createFails = new Error("Making the new member's account: 503 Service Unavailable");
    await expect(recordMembershipPayment(jesse, deps)).rejects.toThrow("503 Service Unavailable");
    expect(store.flagged).toEqual([]);
  });

  it("leaves a payment applied before alone when its mapping is gone", async () => {
    const { store, deps } = setup();
    await recordMembershipPayment(jesse, deps);
    store.levels.clear();
    expect(await recordMembershipPayment(jesse, deps)).toEqual({
      outcome: "ignored",
      why: "applied before",
    });
  });

  it("ignores tickets, donations and payments that haven't gone through, touching nothing", async () => {
    const { store, deps } = setup();
    for (const payment of [
      read(ticketPayment),
      read(donationPayment),
      { ...jesse, status: "pending" },
    ]) {
      expect(await recordMembershipPayment(payment, deps)).toMatchObject({ outcome: "ignored" });
    }
    expect(store.calls).toEqual([]);
  });

  it("keeps a payment applied when the welcome email fails, and sends it on the next try", async () => {
    const { store, deps } = setup();
    deps.sendWelcome.mockRejectedValueOnce(new Error("Resend refused the email (HTTP 429)"));

    await expect(recordMembershipPayment(jesse, deps)).rejects.toThrow("HTTP 429");
    expect(store.payments.get(jesse.id)).toMatchObject({ applied: true, welcomeDue: true });
    expect(store.welcomes).toEqual([]);

    const retry = await recordMembershipPayment(jesse, deps);
    expect(retry).toMatchObject({ outcome: "already_applied", welcomeSent: true });
    expect(store.welcomes).toEqual(["payment-row-1"]);
    expect(deps.sendWelcome).toHaveBeenCalledTimes(2);
  });

  it("sends the welcome email once when two runs apply one payment at the same time", async () => {
    // payment.created and payment.completed, taken by two runs: the second applies the payment
    // while the first is still sending the email.
    const { store, deps } = setup();
    let finishSending = () => {};
    deps.sendWelcome.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishSending = resolve)),
    );

    const first = recordMembershipPayment(jesse, deps);
    await vi.waitFor(() => expect(deps.sendWelcome).toHaveBeenCalledTimes(1));
    const second = await recordMembershipPayment(jesse, deps);
    expect(second).toMatchObject({ outcome: "already_applied", welcomeSent: false });
    finishSending();
    expect(await first).toMatchObject({ outcome: "applied", welcomeSent: true });

    expect(deps.sendWelcome).toHaveBeenCalledTimes(1);
    expect(store.welcomes).toEqual(["payment-row-1"]);
    // Later tries find it sent.
    expect(await recordMembershipPayment(jesse, deps)).toMatchObject({ welcomeSent: false });
    expect(deps.sendWelcome).toHaveBeenCalledTimes(1);
  });

  it("gives a welcome email that failed back, so the next try sends it at once", async () => {
    const { store, deps } = setup();
    deps.sendWelcome.mockRejectedValueOnce(new Error("Resend refused the email (HTTP 429)"));

    await expect(recordMembershipPayment(jesse, deps)).rejects.toThrow("HTTP 429");
    expect(store.calls).toContain("releaseWelcome");
    expect(store.payments.get(jesse.id)).toMatchObject({
      welcomeDue: true,
      welcomeClaimedAt: null,
    });

    expect(await recordMembershipPayment(jesse, deps)).toMatchObject({ welcomeSent: true });
    expect(store.welcomes).toEqual(["payment-row-1"]);
  });

  it("leaves a welcome email another run took to it, until that run's claim runs out", async () => {
    // A run took the email and stopped halfway (its function timed out, say).
    const { store, deps } = setup();
    let now = 1_795_990_851_000;
    const clocked = { ...deps, clock: () => now };
    deps.sendWelcome.mockImplementationOnce(() => new Promise<void>(() => {}));
    void recordMembershipPayment(jesse, clocked);
    await vi.waitFor(() => expect(deps.sendWelcome).toHaveBeenCalledTimes(1));

    now += (WELCOME_LEASE_SECONDS - 1) * 1000;
    expect(await recordMembershipPayment(jesse, clocked)).toMatchObject({ welcomeSent: false });
    now += 2_000;
    expect(await recordMembershipPayment(jesse, clocked)).toMatchObject({ welcomeSent: true });
    expect(deps.sendWelcome).toHaveBeenCalledTimes(2);
    expect(store.welcomes).toEqual(["payment-row-1"]);
  });

  it("passes on the administrator who processes a flagged payment again", async () => {
    const { store, deps } = setup();
    await recordMembershipPayment(jesse, deps, { reviewedBy: "admin-id" });
    expect(store.applied[0].reviewedBy).toBe("admin-id");
  });

  it("gives no auto-renew when Zeffy has stopped the payment's subscription since (Process again)", async () => {
    const { store, sent, deps } = setup();

    const result = await recordMembershipPayment(jesse, deps, { renewalStopped: true });

    expect(result).toMatchObject({ outcome: "applied", welcomeSent: true });
    expect(store.applied[0]).toMatchObject({ autoRenew: false, details: jesse });
    expect(store.members[0].autoRenew).toBe(false);
    expect(sent).toEqual([expect.objectContaining({ autoRenew: false })]);
  });
});

describe("an Artist's answer about the Artist Directory (decision 0041)", () => {
  /** An event with the payment of an Artist who gave `answer`, or left the question blank. */
  const joined = (answer?: Parameters<typeof artistAnswering>[0]): StoredEvent => {
    const event = zeffyEvent("payment.completed", artistAnswering(answer));
    return { id: event.id, type: event.type, payload: event, attempts: 1 };
  };
  const withEvents = () => {
    const { store, sent, sendWelcome, deps } = setup();
    return {
      store,
      sent,
      deps: { ...deps, sendWelcome, events: {} as ZeffyEventStore, zeffy: null },
    };
  };
  const PAID_AT = artistAnswering().created * 1000;

  it.each([
    { answer: "No, leave me out", optedOut: true },
    { answer: "Yes, list my act", optedOut: false },
  ])("is recorded once the payment is applied, before the welcome email: $answer", async (each) => {
    const { store, sent, deps } = withEvents();
    const result = await processZeffyEvent(joined(each.answer), deps);

    expect(result).toMatchObject({ outcome: "applied", welcomeSent: true });
    expect(store.directory.get(store.members[0].id)).toEqual({
      optedOut: each.optedOut,
      asOf: PAID_AT,
    });
    expect(store.calls.slice(-4)).toEqual([
      "apply",
      "recordDirectoryAnswer",
      "claimWelcome",
      "welcomeSent",
    ]);
    expect(sent).toMatchObject([{ level: "artist", optedOut: each.optedOut }]);
  });

  it("may be missing: the membership starts all the same, and nothing is recorded", async () => {
    const { store, sent, deps } = withEvents();
    const result = await processZeffyEvent(joined(), deps);

    expect(result).toMatchObject({ outcome: "applied", welcomeSent: true });
    expect(store.calls).not.toContain("recordDirectoryAnswer");
    expect(sent).toMatchObject([{ level: "artist", optedOut: false }]);
  });

  it("decides nothing when it says neither yes nor no, and the log names only the payment", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, deps } = withEvents();
    const result = await processZeffyEvent(joined("Ask me later"), deps);

    expect(result).toMatchObject({ outcome: "applied", welcomeSent: true });
    expect(store.calls).not.toContain("recordDirectoryAnswer");
    expect(logged.mock.calls).toEqual([
      [
        `The answer about the Artist Directory on payment ${artistAnswering().id} says neither yes nor no.`,
      ],
    ]);
    logged.mockRestore();
  });

  it("gives way to what the artist chose on My Account since, however often the payment comes", async () => {
    const { store, sent, deps } = withEvents();
    // The welcome email fails, so it goes out with the next try, after they've opted back in.
    vi.mocked(deps.sendWelcome).mockRejectedValueOnce(new Error("Resend is down"));
    await expect(processZeffyEvent(joined("No, leave me out"), deps)).rejects.toThrow("Resend");
    const [{ id }] = store.members;
    expect(store.directory.get(id)?.optedOut).toBe(true);
    const chosen = { optedOut: false, asOf: PAID_AT + 60_000 };
    store.directory.set(id, chosen);

    const again = await processZeffyEvent(joined("No, leave me out"), deps);

    expect(again).toMatchObject({ outcome: "already_applied", welcomeSent: true });
    expect(store.directory.get(id)).toEqual(chosen);
    expect(sent).toMatchObject([{ optedOut: false }]);
  });

  it("is recorded on the next try when the database fails, and the welcome email waits for it", async () => {
    const { store, sent, deps } = withEvents();
    vi.spyOn(store, "recordDirectoryAnswer").mockRejectedValueOnce(new Error("connection lost"));
    await expect(processZeffyEvent(joined("No, leave me out"), deps)).rejects.toThrow("lost");
    expect(store.payments.get(artistAnswering().id)).toMatchObject({ applied: true });
    expect(sent).toEqual([]);

    await processZeffyEvent(joined("No, leave me out"), deps);

    expect(store.directory.get(store.members[0].id)?.optedOut).toBe(true);
    expect(sent).toMatchObject([{ optedOut: true }]);
  });

  it("isn't kept with the payment, whether it's applied, on the review list or read again", async () => {
    const { store, deps } = withEvents();
    const parsed = parseMembershipPayment(artistAnswering("No, leave me out"));
    if (!parsed.ok) throw new Error(parsed.problem);
    await recordMembershipPayment(parsed.payment, deps);
    await recordMembershipPayment({ ...parsed.payment, refund_status: "full" }, deps, {
      current: true,
    });

    expect(store.directory.get(store.members[0].id)?.optedOut).toBe(true);
    const kept = [store.applied, store.flagged, store.followed].map(([{ details }]) => details);
    expect(kept.map(({ id }) => id)).toEqual(Array(3).fill(parsed.payment.id));
    expect(JSON.stringify(kept)).not.toMatch(/question|leave me out/i);
  });

  it("counts for the Artist level only", async () => {
    const { store, deps } = withEvents();
    const payment = artistAnswering("No, leave me out");
    payment.items[0].rate_id = recurringMembershipPayment.items[0].rate_id;
    const event = zeffyEvent("payment.completed", payment);
    const result = await processZeffyEvent(
      { id: event.id, type: event.type, payload: event, attempts: 1 },
      deps,
    );
    expect(result).toMatchObject({ outcome: "applied" });
    expect(store.applied[0].level).toBe("individual");
    expect(store.calls).not.toContain("recordDirectoryAnswer");
  });
});

describe("recordMembershipPayment after a renewal cancelled in Zeffy (op-0vy.54)", () => {
  /** Jesse joined with yearly auto-renew: the payment is applied, and auto-renew is on. */
  async function onAutoRenew() {
    const context = setup();
    await recordMembershipPayment(jesse, context.deps);
    const member = context.store.members[0];
    expect(member.autoRenew).toBe(true);
    return { ...context, member, expiresAt: member.expiresAt };
  }

  it("turns auto-renew off when the payment, read again, no longer stands as paid", async () => {
    const { store, deps, member, expiresAt, sent } = await onAutoRenew();
    // Zeffy marks every payment of a cancelled renewal Stopped.
    const stopped = { ...jesse, status: "stopped" };
    const changed: string[] = [];

    const result = await recordMembershipPayment(stopped, deps, {
      current: true,
      onChange: (id) => changed.push(id),
    });

    expect(result).toEqual({ outcome: "ignored", why: "not paid" });
    expect(store.followed).toEqual([
      { zeffyPaymentId: jesse.id, autoRenew: false, details: stopped },
    ]);
    expect(member).toMatchObject({ autoRenew: false, expiresAt });
    // Nothing else: no new period, no flag, no email.
    expect(store.applied).toHaveLength(1);
    expect(store.flagged).toEqual([]);
    expect(store.payments.get(jesse.id)).toMatchObject({ applied: true, reason: null });
    expect(sent).toHaveLength(1);
    expect(changed).toEqual([member.id]);
  });

  it("turns auto-renew off when only the subscription stopped, as apply_zeffy_payment does", async () => {
    const { store, deps, member, expiresAt } = await onAutoRenew();
    for (const status of ["cancelled", "stopped"]) {
      store.followed.length = 0;
      member.autoRenew = true;
      const cancelled = { ...jesse, recurring: { ...jesse.recurring!, status } };

      const result = await recordMembershipPayment(cancelled, deps, { current: true });

      expect(result).toMatchObject({ outcome: "already_applied", expiresAt, welcomeSent: false });
      expect(store.applied.at(-1)).toMatchObject({ autoRenew: false, details: cancelled });
      expect(member).toMatchObject({ autoRenew: false, expiresAt });
      expect(store.flagged).toEqual([]);
      // The already-applied path took care of it.
      expect(store.followed).toEqual([]);
    }
  });

  it("leaves auto-renew to the member's latest payment: an older one read again changes nothing", async () => {
    const { store, deps, member } = await onAutoRenew();
    // The next year's payment, renewing by itself: now the latest.
    const renewal = {
      ...jesse,
      id: "zeffy-renewal-2027",
      created: jesse.created + 365 * 24 * 60 * 60,
      recurring: {
        ...jesse.recurring!,
        current_period_end: jesse.recurring!.current_period_end! + 365 * 24 * 60 * 60,
      },
    };
    expect(await recordMembershipPayment(renewal, deps)).toMatchObject({ outcome: "applied" });
    const changed: string[] = [];

    await recordMembershipPayment({ ...jesse, status: "stopped" }, deps, {
      current: true,
      onChange: (id) => changed.push(id),
    });
    await recordMembershipPayment(
      { ...jesse, recurring: { ...jesse.recurring!, status: "cancelled" } },
      deps,
      { current: true },
    );

    expect(store.followed).toHaveLength(1);
    expect(member.autoRenew).toBe(true);
    expect(changed).toEqual([]);
  });

  it("doesn't act on a webhook event's own copy that isn't paid: it may be older than the site's", async () => {
    const { store, deps, member } = await onAutoRenew();
    // payment.created, sent while the payment was still going through, processed after
    // payment.completed.
    const result = await recordMembershipPayment({ ...jesse, status: "processing" }, deps);

    expect(result).toEqual({ outcome: "ignored", why: "not paid" });
    expect(store.calls).not.toContain("followRenewal");
    expect(member.autoRenew).toBe(true);
  });

  it("changes nothing for a payment never applied, read again unpaid", async () => {
    const { store, deps } = setup();

    const result = await recordMembershipPayment({ ...jesse, status: "stopped" }, deps, {
      current: true,
    });

    expect(result).toEqual({ outcome: "ignored", why: "not paid" });
    expect(store.calls).toEqual(["followRenewal"]);
    expect(store.members).toEqual([]);
    expect(store.payments.size).toBe(0);
  });

  it("still leaves a refund to a person, but auto-renew follows the payment read again", async () => {
    const { store, deps, member, expiresAt } = await onAutoRenew();
    const refunded = {
      ...jesse,
      refund_status: "full",
      recurring: { ...jesse.recurring!, status: "cancelled" },
    };

    const result = await recordMembershipPayment(refunded, deps, { current: true });

    expect(result).toMatchObject({ outcome: "flagged", reason: "refunded" });
    expect(store.followed).toEqual([
      { zeffyPaymentId: jesse.id, autoRenew: false, details: refunded },
    ]);
    expect(member).toMatchObject({ autoRenew: false, expiresAt });
  });

  it("keeps auto-renew on for a refund whose subscription Zeffy still renews", async () => {
    const { store, deps, member } = await onAutoRenew();
    const refunded = { ...jesse, refund_status: "full" };

    const result = await recordMembershipPayment(refunded, deps, { current: true });

    expect(result).toMatchObject({ outcome: "flagged", reason: "refunded" });
    expect(store.followed).toEqual([
      { zeffyPaymentId: jesse.id, autoRenew: true, details: refunded },
    ]);
    expect(member.autoRenew).toBe(true);
  });

  it("keeps auto-renew on while the payment read again still renews", async () => {
    const { store, deps, member } = await onAutoRenew();

    await recordMembershipPayment(jesse, deps, { current: true });
    await recordMembershipPayment({ ...jesse, refund_status: "partial" }, deps, { current: true });

    expect(member.autoRenew).toBe(true);
    expect(store.applied.map((each) => each.autoRenew)).toEqual([true, true, true]);
  });
});

describe("processZeffyEvent", () => {
  const event = (type: string, data: unknown, n = 1): StoredEvent => ({
    id: zeffyEvent(type, data, n).id,
    type,
    payload: zeffyEvent(type, data, n),
    attempts: 1,
  });
  function eventDeps(zeffy: EventDeps["zeffy"] = null) {
    const base = setup();
    const events: ZeffyEventStore = { save: vi.fn(), claim: vi.fn(), finish: vi.fn() };
    return { ...base, deps: { ...base.deps, events, zeffy } };
  }

  it("applies the payment that payment.completed and payment.created carry, once", async () => {
    const { deps, sent } = eventDeps();
    expect(
      await processZeffyEvent(event("payment.completed", recurringMembershipPayment), deps),
    ).toMatchObject({
      outcome: "applied",
    });
    expect(
      await processZeffyEvent(event("payment.created", recurringMembershipPayment, 2), deps),
    ).toMatchObject({ outcome: "already_applied" });
    expect(sent).toHaveLength(1);
  });

  it("fetches the payment that payment.updated names, and acts on it as it is now", async () => {
    const getPaymentRecord = vi.fn(async () => ({
      ...recurringMembershipPayment,
      refund_status: "full",
    }));
    const { deps, store } = eventDeps({ getPaymentRecord });
    const result = await processZeffyEvent(
      event("payment.updated", paymentReference(recurringMembershipPayment.id)),
      deps,
    );
    expect(getPaymentRecord).toHaveBeenCalledWith(recurringMembershipPayment.id);
    expect(result).toMatchObject({ outcome: "flagged", reason: "refunded" });
    expect(store.calls).not.toContain("apply");
  });

  it("turns auto-renew off when payment.updated's payment is Stopped now: a renewal cancelled in Zeffy", async () => {
    const getPaymentRecord = vi.fn(async () => ({
      ...recurringMembershipPayment,
      status: "stopped",
    }));
    const { deps, store } = eventDeps({ getPaymentRecord });
    await processZeffyEvent(event("payment.completed", recurringMembershipPayment), deps);
    expect(store.members[0].autoRenew).toBe(true);

    const result = await processZeffyEvent(
      event("payment.updated", paymentReference(recurringMembershipPayment.id), 2),
      deps,
    );

    expect(result).toEqual({ outcome: "ignored", why: "not paid" });
    expect(store.members[0].autoRenew).toBe(false);
    expect(store.followed).toEqual([
      expect.objectContaining({ zeffyPaymentId: recurringMembershipPayment.id, autoRenew: false }),
    ]);
  });

  it("leaves auto-renew alone for payment.created's own copy that isn't paid", async () => {
    const { deps, store } = eventDeps();
    await processZeffyEvent(event("payment.completed", recurringMembershipPayment), deps);

    await processZeffyEvent(
      event("payment.created", { ...recurringMembershipPayment, status: "processing" }, 2),
      deps,
    );

    expect(store.calls).not.toContain("followRenewal");
    expect(store.members[0].autoRenew).toBe(true);
  });

  it("flags a payment Zeffy no longer has as deleted, if the site recorded it", async () => {
    const getPaymentRecord = vi.fn(async () => null);
    const { deps } = eventDeps({ getPaymentRecord });
    await recordMembershipPayment(jesse, deps);
    expect(
      await processZeffyEvent(event("payment.deleted", paymentReference(jesse.id)), deps),
    ).toEqual({ outcome: "deleted", recorded: true });
    expect(
      await processZeffyEvent(event("payment.deleted", paymentReference("never-seen"), 2), deps),
    ).toEqual({ outcome: "deleted", recorded: false });
  });

  it("keeps an id-only event for later while ZEFFY_API_KEY isn't set", async () => {
    const { deps } = eventDeps(null);
    const error = await processZeffyEvent(
      event("payment.updated", paymentReference(jesse.id)),
      deps,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnprocessableEventError);
    expect((error as Error).message).toContain("ZEFFY_API_KEY isn't set");
  });

  it("gives up on an event whose payment can't be read, naming the fields, not the values", async () => {
    const { deps } = eventDeps();
    const { amount, ...noAmount } = recurringMembershipPayment;
    void amount;
    const error = await processZeffyEvent(event("payment.completed", noAmount), deps).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(UnprocessableEventError);
    expect((error as Error).message).toContain("amount");
    expect((error as Error).message).not.toContain("@");
    await expect(processZeffyEvent(event("payment.updated", {}), deps)).rejects.toBeInstanceOf(
      UnprocessableEventError,
    );
  });

  it("ignores contact events and kinds it doesn't know", async () => {
    const { deps, store } = eventDeps();
    for (const type of ["contact.created", "contact.updated", "something.new"]) {
      expect(await processZeffyEvent(event(type, { id: "x" }), deps)).toEqual({
        outcome: "ignored",
        why: `a ${type} event`,
      });
    }
    expect(store.calls).toEqual([]);
  });
});

describe("processZeffyEvents", () => {
  function run(
    stored: StoredEvent[],
    { clock = () => 0, deadline }: { clock?: () => number; deadline?: number } = {},
  ) {
    const base = setup();
    const onCreated = vi.fn();
    const finished: { id: string; result: { error?: string; retry?: boolean } }[] = [];
    const events: ZeffyEventStore = {
      save: vi.fn(),
      claim: vi.fn(async () => stored),
      finish: vi.fn(async (id, result) => {
        finished.push({ id, result });
      }),
    };
    const deps: EventDeps = { ...base.deps, events, zeffy: null, clock };
    return {
      ...base,
      events,
      finished,
      onCreated,
      summary: processZeffyEvents(deps, { limit: 10, deadline, onCreated }),
    };
  }
  const stored = (type: string, data: unknown, n: number): StoredEvent => ({
    id: `event-${n}`,
    type,
    payload: { id: `event-${n}`, type, data },
    attempts: 1,
  });

  it("takes the waiting events, processes them in order and records each result", async () => {
    const { summary, events, finished, store, onCreated } = run([
      stored("payment.completed", recurringMembershipPayment, 1),
      stored("payment.completed", { ...recurringMembershipPayment, amount: "x" }, 2),
      stored("payment.updated", paymentReference(jesse.id), 3),
      stored("contact.created", { id: "c" }, 4),
    ]);
    const result = await summary;

    expect(events.claim).toHaveBeenCalledWith(10, EVENT_LEASE_SECONDS, MAX_EVENT_ATTEMPTS);
    expect(finished).toEqual([
      { id: "event-1", result: {} },
      { id: "event-2", result: { error: expect.stringContaining("amount"), retry: false } },
      { id: "event-3", result: { error: expect.stringContaining("ZEFFY_API_KEY"), retry: true } },
      { id: "event-4", result: {} },
    ]);
    expect(result).toEqual({
      processed: 2,
      failed: 2,
      changedProfiles: [store.members[0].id],
      errors: [
        expect.stringMatching(/^Zeffy event event-2 \(payment\.completed\): .*amount/),
        expect.stringMatching(/^Zeffy event event-3 \(payment\.updated\): .*ZEFFY_API_KEY/),
      ],
    });
    expect(JSON.stringify(result)).not.toContain("@");
    // The new member's address goes to the caller, for their Zeffy contact, never to the summary.
    expect(onCreated.mock.calls).toEqual([
      [
        {
          profileId: store.members[0].id,
          email: "jesse.carter@example.com",
          firstName: "Jesse",
          lastName: "Carter",
        },
      ],
    ]);
  });

  it("finishes the event of a payment whose buyer address Supabase Auth refuses: it's on the review list", async () => {
    const refused = {
      ...recurringMembershipPayment,
      buyer: { ...recurringMembershipPayment.buyer, email: "x@example.com." },
    };
    const { summary, finished, store } = run([stored("payment.completed", refused, 1)]);
    expect(await summary).toEqual({ processed: 1, failed: 0, changedProfiles: [], errors: [] });
    expect(finished).toEqual([{ id: "event-1", result: {} }]);
    expect(store.flagged).toEqual([expect.objectContaining({ reason: "unmatched" })]);
  });

  it("starts no event after the deadline: the rest wait for their lease to run out", async () => {
    let now = 0;
    const { summary, finished } = run(
      [
        stored("payment.completed", recurringMembershipPayment, 1),
        stored("contact.created", { id: "c" }, 2),
      ],
      {
        clock: () => {
          now += 600;
          return now;
        },
        deadline: 1_000,
      },
    );
    expect((await summary).processed).toBe(1);
    expect(finished.map((each) => each.id)).toEqual(["event-1"]);
  });

  it("never throws: a failing store ends up in the errors", async () => {
    const base = setup();
    const events: ZeffyEventStore = {
      save: vi.fn(),
      claim: vi.fn(async () => {
        throw new Error("claim_zeffy_events: 57014 canceling statement");
      }),
      finish: vi.fn(),
    };
    expect(await processZeffyEvents({ ...base.deps, events, zeffy: null }, { limit: 5 })).toEqual({
      processed: 0,
      failed: 0,
      changedProfiles: [],
      errors: [
        "Taking the stored Zeffy events failed: claim_zeffy_events: 57014 canceling statement",
      ],
    });

    const failingFinish: ZeffyEventStore = {
      save: vi.fn(),
      claim: vi.fn(async () => [stored("payment.updated", paymentReference(jesse.id), 1)]),
      finish: vi.fn(async () => {
        throw new Error("lost the connection");
      }),
    };
    const summary = await processZeffyEvents(
      { ...base.deps, events: failingFinish, zeffy: null },
      { limit: 5 },
    );
    expect(summary.errors).toEqual([
      expect.stringContaining("event-1"),
      "Recording the failure of Zeffy event event-1 failed: lost the connection",
    ]);
  });
});

// The membership campaign's id is what the fixtures pay into.
it("uses the Society's membership form", () => {
  expect(jesse.campaign_id).toBe(MEMBERSHIP_CAMPAIGN_ID);
});
