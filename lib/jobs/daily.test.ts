// @vitest-environment node
// The daily jobs with a fake clock, a store kept in memory and a sender that records what it's
// given. Which emails are due on which day is the database's job, tested in
// supabase/tests/membership_emails_test.sql; e2e/daily-jobs.spec.ts runs these jobs against it.
// The classifieds step is tested in lib/jobs/listings.test.ts and the deletion of former members'
// records in lib/jobs/former-members.test.ts; here, only where they run.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ZEFFY_MANAGE_PAYMENT_URL } from "@/lib/zeffy/manage-payment";
import { SOCIETY_TIME_ZONE } from "@/sanity/schemas/options";
import type { OutgoingEmail, SendEmail } from "@/lib/email/send";
import type { MailerLiteClient } from "@/lib/mailerlite/client";
import type { MailerLiteStore, MailerLiteSyncSummary } from "@/lib/mailerlite/sync";
import {
  idempotencyKey,
  runDailyJobs,
  type DailyJobsOptions,
  type DueMembershipEmail,
  type MembershipStore,
} from "./daily";
import type { FormerMemberStore, GigSenderStore } from "./former-members";
import type { DueListingReminder, ListingStore } from "./listings";

// A stand-in for the MailerLite group sync: lib/mailerlite/sync.test.ts tests it.
const mailerLite = vi.hoisted(() => ({ syncMailerLite: vi.fn() }));
vi.mock("@/lib/mailerlite/sync", () => mailerLite);

const NOW = new Date("2026-11-26T13:00:00Z");
const SITE_URL = "https://ozarkblues.example";

const REMINDER: DueMembershipEmail = {
  profileId: "00000000-0000-4000-8100-000000000011",
  kind: "renewal_reminder",
  expiresAt: "2026-12-26T18:00:00+00:00",
  email: "bev.grant@example.com",
  firstName: "Bev",
  level: "individual",
  autoRenew: false,
};
const LAST_REMINDER: DueMembershipEmail = {
  profileId: "00000000-0000-4000-8100-000000000012",
  kind: "renewal_last_reminder",
  expiresAt: "2026-12-03T18:00:00+00:00",
  email: "otis.ivy@example.com",
  firstName: null,
  level: "individual",
  autoRenew: false,
};
const LAPSED: DueMembershipEmail = {
  profileId: "00000000-0000-4000-8100-000000000014",
  kind: "membership_lapsed",
  expiresAt: "2026-11-12T18:00:00+00:00",
  email: "lena.park@example.com",
  firstName: "Lena",
  level: "artist",
  autoRenew: false,
};
// The same two reminders' days, for members on yearly auto-renew.
const AUTO_RENEW_REMINDER: DueMembershipEmail = {
  profileId: "00000000-0000-4000-8100-000000000015",
  kind: "renewal_reminder",
  expiresAt: "2026-12-26T18:00:00+00:00",
  email: "ray.cole@example.com",
  firstName: "Ray",
  level: "artist",
  autoRenew: true,
};
const AUTO_RENEW_LAST_REMINDER: DueMembershipEmail = {
  profileId: "00000000-0000-4000-8100-000000000016",
  kind: "renewal_last_reminder",
  expiresAt: "2026-12-03T18:00:00+00:00",
  email: "mae.dunn@example.com",
  firstName: null,
  level: "sponsor",
  autoRenew: true,
};

// And a member on yearly auto-renew whose renewal payment failed, so their membership ended.
const AUTO_RENEW_LAPSED: DueMembershipEmail = {
  profileId: "00000000-0000-4000-8100-000000000017",
  kind: "membership_lapsed",
  expiresAt: "2026-11-12T18:00:00+00:00",
  email: "gus.hale@example.com",
  firstName: "Gus",
  level: "individual",
  autoRenew: true,
};

type Claim = { email: DueMembershipEmail; providerId?: string; sentAt?: Date };

/**
 * A store in memory that works like the database: an email is due until it's claimed, an email can
 * be claimed once, and no renewal reminder is due while Zeffy sends them.
 */
function memoryStore(due: DueMembershipEmail[]) {
  const claims = new Map<number, Claim>();
  let nextId = 1;
  const same = (a: DueMembershipEmail, b: DueMembershipEmail) =>
    a.profileId === b.profileId && a.kind === b.kind && a.expiresAt === b.expiresAt;
  const isClaimed = (email: DueMembershipEmail) =>
    [...claims.values()].some((claim) => same(claim.email, email));

  const store = {
    claims,
    refreshStatuses: vi.fn<MembershipStore["refreshStatuses"]>(async () => ({
      expiring: 2,
      lapsed: 1,
    })),
    dueEmails: vi.fn<MembershipStore["dueEmails"]>(async (_now, renewalReminders) =>
      due.filter(
        (email) => !isClaimed(email) && (renewalReminders || email.kind === "membership_lapsed"),
      ),
    ),
    claim: vi.fn<MembershipStore["claim"]>(async (email) => {
      if (isClaimed(email)) return null;
      const id = nextId++;
      claims.set(id, { email });
      return id;
    }),
    markSent: vi.fn<MembershipStore["markSent"]>(async (id, providerId, sentAt) => {
      Object.assign(claims.get(id)!, { providerId, sentAt });
    }),
    release: vi.fn<MembershipStore["release"]>(async (id) => {
      claims.delete(id);
    }),
  };
  return store satisfies MembershipStore;
}

/** A classifieds store in memory: `expired` listings come down, and `due` reminders go out once. */
function listingStore(due: DueListingReminder[] = [], expired = 0) {
  const claimed = new Set<string>();
  const store = {
    expire: vi.fn<ListingStore["expire"]>(async () => expired),
    dueReminders: vi.fn<ListingStore["dueReminders"]>(async () =>
      due.filter((reminder) => !claimed.has(reminder.listingId)),
    ),
    claim: vi.fn<ListingStore["claim"]>(async (reminder) => {
      if (claimed.has(reminder.listingId)) return null;
      claimed.add(reminder.listingId);
      return claimed.size;
    }),
    markSent: vi.fn<ListingStore["markSent"]>(async () => {}),
    release: vi.fn<ListingStore["release"]>(async () => {}),
    deleteExpired: vi.fn<ListingStore["deleteExpired"]>(async () => 0),
    deletePhotos: vi.fn<ListingStore["deletePhotos"]>(async () => 0),
  };
  return store satisfies ListingStore;
}

/**
 * Former members in memory: the `due` ones are deleted once, each deletion noting them for their
 * gigs.
 */
function formerMemberStore(due: string[] = []) {
  const left = new Set(due);
  const noted = new Set<string>();
  const store = {
    due: vi.fn<FormerMemberStore["due"]>(async () => [...left]),
    delete: vi.fn<FormerMemberStore["delete"]>(async (profileId) => {
      if (!left.delete(profileId)) return false;
      noted.add(profileId);
      return true;
    }),
    deletePaymentsWithoutMember: vi.fn<FormerMemberStore["deletePaymentsWithoutMember"]>(
      async () => 0,
    ),
    notedGigSenders: vi.fn<FormerMemberStore["notedGigSenders"]>(async () => [...noted]),
    forgetGigSender: vi.fn<FormerMemberStore["forgetGigSender"]>(async (profileId) => {
      noted.delete(profileId);
    }),
  };
  return store satisfies FormerMemberStore;
}

/** Gigs in Sanity: each member named sent one. */
function gigSenderStore() {
  return { remove: vi.fn<GigSenderStore["remove"]>(async () => 1) } satisfies GigSenderStore;
}

const VOCALIST: DueListingReminder = {
  listingId: "00000000-0000-4000-8200-000000000002",
  expiresAt: "2026-11-30T22:41:07.123+00:00",
  title: "Vocalist available for weekend gigs",
  email: "tasha.moore@example.com",
  firstName: "Tasha",
};

/** A sender that records each email and answers with an id, or fails for the given addresses. */
function recordingSender(failFor: string[] = []) {
  const sent: OutgoingEmail[] = [];
  const send = vi.fn<SendEmail>(async (email) => {
    if (failFor.includes(email.to)) {
      throw new Error("Resend refused the email (HTTP 422 validation_error): Invalid `to` field.");
    }
    sent.push(email);
    return { id: `email-${sent.length}` };
  });
  return { send, sent };
}

function options(
  store: MembershipStore,
  send: SendEmail,
  extra: Partial<DailyJobsOptions> = {},
): DailyJobsOptions {
  return {
    now: NOW,
    store,
    formerMembers: formerMemberStore(),
    listings: listingStore(),
    send,
    siteUrl: SITE_URL,
    clock: () => NOW.getTime(),
    zeffySendsRenewalReminders: async () => false,
    ...extra,
  };
}

describe("runDailyJobs", () => {
  it("updates the statuses, then sends each email due with its template", async () => {
    const store = memoryStore([REMINDER, LAST_REMINDER, LAPSED]);
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(options(store, send));

    expect(store.refreshStatuses).toHaveBeenCalledExactlyOnceWith(NOW);
    expect(store.dueEmails).toHaveBeenCalledExactlyOnceWith(NOW, true);
    expect(sent.map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: "bev.grant@example.com", subject: "Time to renew your Ozark Blues Society membership" },
      {
        to: "otis.ivy@example.com",
        subject: "Last reminder: your membership ends on December 3, 2026",
      },
      { to: "lena.park@example.com", subject: "Your Ozark Blues Society membership has ended" },
    ]);
    expect(summary).toEqual({
      ranAt: "2026-11-26T13:00:00.000Z",
      statuses: { active: 0, expiring: 2, lapsed: 1 },
      emails: {
        sent: { renewal_reminder: 1, renewal_last_reminder: 1, membership_lapsed: 1 },
        failed: 0,
        claimedElsewhere: 0,
        deferred: 0,
        zeffySendsRenewalReminders: false,
      },
      formerMembers: {
        deleted: 0,
        failed: 0,
        deferred: 0,
        paymentsWithoutMember: 0,
        gigNames: "off",
      },
      listings: {
        expired: 0,
        deleted: 0,
        photosDeleted: 0,
        reminders: { sent: 0, failed: 0, claimedElsewhere: 0, deferred: 0 },
      },
      mailerLite: "off",
      zeffy: "off",
      errors: [],
    });
    expect(mailerLite.syncMailerLite).not.toHaveBeenCalled();
  });

  it("first reconciles the Zeffy payments, within its share of the time, and reports what it did", async () => {
    const store = memoryStore([REMINDER]);
    const { send } = recordingSender();
    const counts = {
      createdFrom: "2026-11-23T13:00:00.000Z",
      complete: true,
      events: { processed: 1, failed: 0 },
      payments: {
        seen: 4,
        applied: 1,
        flagged: 1,
        unchanged: 2,
        unreadable: 0,
        failed: 0,
        deferred: 0,
      },
      renewals: { checked: 2, stopped: 1, failed: 0, deferred: 0 },
      notInZeffy: { written: 0, waiting: 0 },
    };
    const zeffy = vi.fn(async () => ({
      ...counts,
      changedProfiles: ["profile-1"],
      errors: ["Zeffy payment p9: something"],
    }));

    const summary = await runDailyJobs(
      options(store, send, { zeffy, deadline: NOW.getTime() + 15_000 }),
    );

    expect(zeffy).toHaveBeenCalledExactlyOnceWith({ now: NOW, deadline: NOW.getTime() + 5_000 });
    expect(zeffy.mock.invocationCallOrder[0]).toBeLessThan(
      store.refreshStatuses.mock.invocationCallOrder[0],
    );
    expect(summary.zeffy).toEqual(counts);
    expect(summary.errors).toEqual(["Zeffy payment p9: something"]);
  });

  it("gives the Zeffy step no more time than the run has left, and reports one that threw as failed", async () => {
    const zeffy = vi.fn(async () => {
      throw new Error("unexpected");
    });
    const summary = await runDailyJobs(
      options(memoryStore([]), recordingSender().send, { zeffy, deadline: NOW.getTime() + 2_000 }),
    );
    expect(zeffy).toHaveBeenCalledExactlyOnceWith({ now: NOW, deadline: NOW.getTime() + 2_000 });
    expect(summary.zeffy).toBe("failed");
    expect(summary.errors).toEqual(["Reconciling the Zeffy payments failed: unexpected"]);
  });

  it("deletes the former members due after the emails, before the steps that clear up after them", async () => {
    const store = memoryStore([REMINDER]);
    const formerMembers = formerMemberStore(["profile-1", "profile-2"]);
    formerMembers.deletePaymentsWithoutMember.mockResolvedValueOnce(3);
    const gigSenders = gigSenderStore();
    const listings = listingStore();
    const { send } = recordingSender();
    mailerLite.syncMailerLite.mockResolvedValueOnce({
      ...{ synced: 0, removed: 2, claimedElsewhere: 0, deferred: 0, failed: 0 },
      errors: [],
    });
    const sync = {
      client: { kind: "MailerLite client" } as unknown as MailerLiteClient,
      store: { kind: "MailerLite store" } as unknown as MailerLiteStore,
    };

    const summary = await runDailyJobs(
      options(store, send, { formerMembers, gigSenders, listings, mailerLite: sync }),
    );

    expect(formerMembers.due).toHaveBeenCalledExactlyOnceWith(NOW);
    expect(formerMembers.delete.mock.calls).toEqual([
      ["profile-1", NOW],
      ["profile-2", NOW],
    ]);
    expect(formerMembers.deletePaymentsWithoutMember).toHaveBeenCalledExactlyOnceWith(NOW);
    expect(gigSenders.remove.mock.calls).toEqual([["profile-1"], ["profile-2"]]);
    expect(summary.formerMembers).toEqual({
      deleted: 2,
      failed: 0,
      deferred: 0,
      paymentsWithoutMember: 3,
      gigNames: { removed: 2, failed: 0, deferred: 0 },
    });
    // The classifieds step deletes their photos, and the MailerLite sync takes them out of the
    // member groups.
    const order = [
      send,
      formerMembers.delete,
      gigSenders.remove,
      listings.deletePhotos,
      mailerLite.syncMailerLite,
    ].map((step) => step.mock.invocationCallOrder.at(-1)!);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(JSON.stringify(summary)).not.toContain("profile-");
  });

  it("goes on with the rest of the run when a former member can't be deleted", async () => {
    const formerMembers = formerMemberStore(["profile-1", "profile-2"]);
    formerMembers.delete.mockRejectedValueOnce(
      new Error("delete_former_member: 57014 canceling statement due to statement timeout"),
    );
    const listings = listingStore([VOCALIST], 1);
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(options(memoryStore([]), send, { formerMembers, listings }));

    expect(summary.formerMembers).toEqual({
      deleted: 1,
      failed: 1,
      deferred: 0,
      paymentsWithoutMember: 0,
      gigNames: "off",
    });
    expect(summary.errors).toEqual([
      "Deleting the records of former member profile-1 failed, so the next run tries again: delete_former_member: 57014 canceling statement due to statement timeout",
    ]);
    expect(sent.map((email) => email.to)).toEqual(["tasha.moore@example.com"]);
    expect(summary.listings.expired).toBe(1);
  });

  it("starts no former member's deletion once the run's time is up", async () => {
    const formerMembers = formerMemberStore(["profile-1", "profile-2"]);
    const gigSenders = gigSenderStore();
    const { send } = recordingSender();

    const summary = await runDailyJobs(
      options(memoryStore([]), send, { formerMembers, gigSenders, deadline: NOW.getTime() }),
    );

    expect(formerMembers.delete).not.toHaveBeenCalled();
    expect(gigSenders.remove).not.toHaveBeenCalled();
    expect(summary.formerMembers).toEqual({
      deleted: 0,
      failed: 0,
      deferred: 2,
      paymentsWithoutMember: 0,
      gigNames: { removed: 0, failed: 0, deferred: 0 },
    });
  });

  it("then takes down the listings whose time is up and reminds posters, in the time left", async () => {
    const store = memoryStore([REMINDER]);
    const listings = listingStore([VOCALIST], 3);
    listings.deleteExpired.mockResolvedValueOnce(2);
    listings.deletePhotos.mockResolvedValueOnce(1);
    const { send, sent } = recordingSender();
    mailerLite.syncMailerLite.mockResolvedValueOnce({
      ...{ synced: 0, removed: 0, claimedElsewhere: 0, deferred: 0, failed: 0 },
      errors: [],
    });
    const sync = {
      client: { kind: "MailerLite client" } as unknown as MailerLiteClient,
      store: { kind: "MailerLite store" } as unknown as MailerLiteStore,
    };

    const summary = await runDailyJobs(options(store, send, { listings, mailerLite: sync }));

    expect(listings.expire).toHaveBeenCalledExactlyOnceWith(NOW);
    expect(sent.map((email) => email.to)).toEqual([
      "bev.grant@example.com",
      "tasha.moore@example.com",
    ]);
    expect(summary.listings).toEqual({
      expired: 3,
      deleted: 2,
      photosDeleted: 1,
      reminders: { sent: 1, failed: 0, claimedElsewhere: 0, deferred: 0 },
    });
    // After the membership emails, before the MailerLite sync.
    expect(store.dueEmails.mock.invocationCallOrder[0]).toBeLessThan(
      listings.expire.mock.invocationCallOrder[0],
    );
    expect(listings.dueReminders.mock.invocationCallOrder[0]).toBeLessThan(
      mailerLite.syncMailerLite.mock.invocationCallOrder[0],
    );
  });

  it("starts no listing reminder once the membership emails have used up the time", async () => {
    const store = memoryStore([REMINDER]);
    const listings = listingStore([VOCALIST], 1);
    const { send, sent } = recordingSender();
    let time = NOW.getTime();
    send.mockImplementation(async (email) => {
      time += 12_000;
      sent.push(email);
      return { id: `email-${sent.length}` };
    });

    const summary = await runDailyJobs(
      options(store, send, { listings, clock: () => time, deadline: NOW.getTime() + 10_000 }),
    );

    expect(sent.map((email) => email.to)).toEqual(["bev.grant@example.com"]);
    // Taking listings down sends nothing, so it still happens.
    expect(summary.listings).toEqual({
      expired: 1,
      deleted: 0,
      photosDeleted: 0,
      reminders: { sent: 0, failed: 0, claimedElsewhere: 0, deferred: 1 },
    });
  });

  it("reports what the listing step got wrong with the rest of the run's errors", async () => {
    const listings = listingStore([VOCALIST]);
    listings.expire.mockRejectedValueOnce(new Error("expire_listings: 57014 timeout"));
    const { send } = recordingSender(["tasha.moore@example.com"]);

    const summary = await runDailyJobs(options(memoryStore([]), send, { listings }));

    expect(summary.errors).toEqual([
      "Taking down the expired listings failed: expire_listings: 57014 timeout",
      "Sending the reminder for listing 00000000-0000-4000-8200-000000000002: Resend refused the email (HTTP 422 validation_error): Invalid `to` field.",
    ]);
    expect(summary.errors.join()).not.toContain("tasha.moore@example.com");
  });

  it("then syncs the MailerLite groups, in the time left, and reports what it did", async () => {
    const store = memoryStore([REMINDER]);
    const { send } = recordingSender();
    const sync = {
      client: { kind: "MailerLite client" } as unknown as MailerLiteClient,
      store: { kind: "MailerLite store" } as unknown as MailerLiteStore,
    };
    const clock = () => NOW.getTime();
    const synced: MailerLiteSyncSummary = {
      ...{ synced: 2, removed: 1, claimedElsewhere: 0, deferred: 3, failed: 1 },
      errors: ["MailerLite sync: syncing profile p1 failed: MailerLite refused (HTTP 422)"],
    };
    mailerLite.syncMailerLite.mockResolvedValueOnce(synced);

    const summary = await runDailyJobs(
      options(store, send, { mailerLite: sync, clock, deadline: NOW.getTime() + 15_000 }),
    );

    expect(mailerLite.syncMailerLite).toHaveBeenCalledExactlyOnceWith({
      ...sync,
      clock,
      deadline: NOW.getTime() + 15_000,
    });
    // After the statuses are up to date and the emails sent.
    const [syncOrder] = mailerLite.syncMailerLite.mock.invocationCallOrder;
    expect(store.refreshStatuses.mock.invocationCallOrder[0]).toBeLessThan(syncOrder);
    expect(send.mock.invocationCallOrder[0]).toBeLessThan(syncOrder);
    expect(summary.mailerLite).toEqual({
      synced: 2,
      removed: 1,
      claimedElsewhere: 0,
      deferred: 3,
      failed: 1,
    });
    expect(summary.errors).toEqual(synced.errors);
  });

  it("fills each template from the member's profile, with links to the site", async () => {
    const { send, sent } = recordingSender();

    await runDailyJobs(options(memoryStore([REMINDER, LAST_REMINDER]), send));

    const [reminder, lastReminder] = sent;
    expect(reminder.html).toContain("Time to renew, Bev");
    expect(reminder.text).toContain("Your membership ends on December 26, 2026.");
    expect(reminder.text).toMatch(/Membership +Individual\n/);
    expect(reminder.html).toContain(`href="${SITE_URL}/join"`);
    // No first name: the greeting does without.
    expect(lastReminder.html).not.toContain("null");
    expect(lastReminder.text).toContain("December 3, 2026");
  });

  it("sends a member on auto-renew a notice that the membership renews by itself, not a reminder to pay", async () => {
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(
      options(memoryStore([AUTO_RENEW_REMINDER, AUTO_RENEW_LAST_REMINDER, REMINDER]), send),
    );

    expect(sent.map(({ to, subject }) => ({ to, subject }))).toEqual([
      {
        to: "ray.cole@example.com",
        subject: "Your Ozark Blues Society membership renews on December 26, 2026",
      },
      {
        to: "mae.dunn@example.com",
        subject: "Reminder: your membership renews on December 3, 2026",
      },
      { to: "bev.grant@example.com", subject: "Time to renew your Ozark Blues Society membership" },
    ]);
    const [notice, lastNotice, reminder] = sent;
    for (const email of [notice, lastNotice]) {
      expect(email.html).toContain(`href="${ZEFFY_MANAGE_PAYMENT_URL}"`);
      expect(email.html).not.toContain(`href="${SITE_URL}/join"`);
      expect(email.text).not.toContain("Pay for another year");
    }
    expect(notice.html).toContain("Your renewal is coming up, Ray");
    expect(lastNotice.text).toMatch(/Membership +Sponsor\n/);
    expect(reminder.html).toContain(`href="${SITE_URL}/join"`);
    // Claimed and counted under the reminders' kinds: one 30-day and one 7-day email a member.
    expect(summary.emails.sent).toEqual({
      renewal_reminder: 2,
      renewal_last_reminder: 1,
      membership_lapsed: 0,
    });
    expect(send.mock.calls[0][0].idempotencyKey).toBe(
      "renewal_reminder/00000000-0000-4000-8100-000000000015/2026-12-26T18:00:00+00:00",
    );
  });

  it("sends a member whose auto-renewal failed to Zeffy, to update their card, in the lapsed note", async () => {
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(
      options(memoryStore([LAPSED, AUTO_RENEW_LAPSED]), send, {
        // Zeffy's own reminders don't replace the lapsed note, in either version.
        zeffySendsRenewalReminders: async () => true,
      }),
    );

    expect(sent.map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: "lena.park@example.com", subject: "Your Ozark Blues Society membership has ended" },
      { to: "gus.hale@example.com", subject: "Your Ozark Blues Society membership didn't renew" },
    ]);
    const [note, failedRenewal] = sent;
    expect(failedRenewal.html).toContain("Gus, your membership has ended");
    expect(failedRenewal.text).toContain(`Update your card on Zeffy ${ZEFFY_MANAGE_PAYMENT_URL}`);
    expect(failedRenewal.html).toContain(`href="${SITE_URL}/join"`);
    // Everyone else's note is as it was: renew on the website.
    expect(note.text).toContain(`Renew your membership ${SITE_URL}/join`);
    expect(note.html).not.toContain(`href="${ZEFFY_MANAGE_PAYMENT_URL}"`);
    // Claimed and counted as the lapsed note: one a member, whichever version it is.
    expect(summary.emails.sent).toEqual({
      renewal_reminder: 0,
      renewal_last_reminder: 0,
      membership_lapsed: 2,
    });
    expect(send.mock.calls[1][0].idempotencyKey).toBe(
      "membership_lapsed/00000000-0000-4000-8100-000000000017/2026-11-12T18:00:00+00:00",
    );
  });

  it("sends no renewal reminder or notice while Zeffy sends the reminders, but still the lapsed note", async () => {
    const store = memoryStore([REMINDER, AUTO_RENEW_LAST_REMINDER, LAPSED]);
    const { send, sent } = recordingSender();
    const zeffySendsRenewalReminders = vi.fn(async () => true);

    const summary = await runDailyJobs(options(store, send, { zeffySendsRenewalReminders }));

    expect(zeffySendsRenewalReminders).toHaveBeenCalledOnce();
    expect(store.dueEmails).toHaveBeenCalledExactlyOnceWith(NOW, false);
    expect(sent.map((email) => email.to)).toEqual(["lena.park@example.com"]);
    expect(summary.emails.sent).toEqual({
      renewal_reminder: 0,
      renewal_last_reminder: 0,
      membership_lapsed: 1,
    });
    expect(summary.emails.zeffySendsRenewalReminders).toBe(true);
    expect(summary.errors).toEqual([]);

    // Turned off again the same day: the reminders, unclaimed, go out on the next run.
    const next = recordingSender();
    await runDailyJobs(options(store, next.send));
    expect(next.sent.map((email) => email.to)).toEqual([
      "bev.grant@example.com",
      "mae.dunn@example.com",
    ]);
  });

  it("holds the renewal reminders back for the next run when the setting can't be read", async () => {
    const store = memoryStore([REMINDER, AUTO_RENEW_REMINDER, LAPSED]);
    const { send, sent } = recordingSender();
    const zeffySendsRenewalReminders = vi.fn(async () => {
      throw new Error("Request timed out");
    });

    const summary = await runDailyJobs(options(store, send, { zeffySendsRenewalReminders }));

    expect(store.dueEmails).toHaveBeenCalledExactlyOnceWith(NOW, false);
    expect(sent.map((email) => email.to)).toEqual(["lena.park@example.com"]);
    expect(summary.emails.zeffySendsRenewalReminders).toBeNull();
    expect(summary.errors).toEqual([
      `Reading Site settings' "Zeffy sends renewal reminders" failed, so the renewal reminders wait for the next run: Request timed out`,
    ]);
    // Statuses, listings and the rest of the run go ahead.
    expect(summary.statuses).toEqual({ active: 0, expiring: 2, lapsed: 1 });
  });

  it("names each email for Resend, so a retried send isn't delivered twice", async () => {
    const { send } = recordingSender();

    await runDailyJobs(options(memoryStore([REMINDER]), send));

    expect(send.mock.calls[0][0].idempotencyKey).toBe(
      "renewal_reminder/00000000-0000-4000-8100-000000000011/2026-12-26T18:00:00+00:00",
    );
    expect(idempotencyKey(REMINDER).length).toBeLessThanOrEqual(256);
  });

  it("records each email as sent, with the email service's id and the time", async () => {
    const store = memoryStore([REMINDER, LAPSED]);
    const { send } = recordingSender();
    const sentAt = NOW.getTime() + 1500;

    await runDailyJobs(options(store, send, { clock: () => sentAt }));

    expect([...store.claims.values()]).toEqual([
      { email: REMINDER, providerId: "email-1", sentAt: new Date(sentAt) },
      { email: LAPSED, providerId: "email-2", sentAt: new Date(sentAt) },
    ]);
  });

  it("sends nothing twice when it runs again the same day", async () => {
    const store = memoryStore([REMINDER, LAST_REMINDER, LAPSED]);
    const { send, sent } = recordingSender();

    await runDailyJobs(options(store, send));
    const again = await runDailyJobs(options(store, send));

    expect(sent).toHaveLength(3);
    expect(again.emails.sent).toEqual({
      renewal_reminder: 0,
      renewal_last_reminder: 0,
      membership_lapsed: 0,
    });
  });

  it("leaves an email another run has claimed to that run", async () => {
    const store = memoryStore([REMINDER, LAPSED]);
    // Another run claims the reminder between this run's list and its claim.
    await store.claim(REMINDER);
    store.dueEmails.mockResolvedValueOnce([REMINDER, LAPSED]);
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(options(store, send));

    expect(sent.map((email) => email.to)).toEqual(["lena.park@example.com"]);
    expect(summary.emails.claimedElsewhere).toBe(1);
    expect(summary.errors).toEqual([]);
  });

  it("gives up the claim of an email that failed, so the next run sends it", async () => {
    const store = memoryStore([REMINDER, LAPSED]);
    const failing = recordingSender(["bev.grant@example.com"]);

    const summary = await runDailyJobs(options(store, failing.send));

    expect(failing.sent.map((email) => email.to)).toEqual(["lena.park@example.com"]);
    expect(summary.emails.failed).toBe(1);
    expect(summary.emails.sent.membership_lapsed).toBe(1);
    expect(summary.errors).toEqual([
      "Sending renewal_reminder for profile 00000000-0000-4000-8100-000000000011: Resend refused the email (HTTP 422 validation_error): Invalid `to` field.",
    ]);
    expect(summary.errors.join()).not.toContain("bev.grant@example.com");
    expect(store.release).toHaveBeenCalledExactlyOnceWith(1);

    const next = recordingSender();
    const nextSummary = await runDailyJobs(options(store, next.send));

    expect(next.sent.map((email) => email.to)).toEqual(["bev.grant@example.com"]);
    expect(nextSummary.emails.failed).toBe(0);
  });

  it("gives up the claim of an email that couldn't be rendered", async () => {
    const store = memoryStore([{ ...REMINDER, expiresAt: "soon" }]);
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(options(store, send));

    expect(sent).toEqual([]);
    expect(summary.emails.failed).toBe(1);
    expect(summary.errors).toEqual([
      'Sending renewal_reminder for profile 00000000-0000-4000-8100-000000000011: Not a date: "soon"',
    ]);
    expect(store.claims.size).toBe(0);
  });

  it("keeps the claim when giving it up fails: better a missed email than a duplicate", async () => {
    const store = memoryStore([REMINDER]);
    store.release.mockRejectedValueOnce(new Error("fetch failed"));
    const failing = recordingSender(["bev.grant@example.com"]);

    const summary = await runDailyJobs(options(store, failing.send));

    expect(store.claims.size).toBe(1);
    expect(summary.errors).toEqual([
      expect.stringContaining("Sending renewal_reminder for profile"),
      "Releasing claim 1 failed, so it won't be retried: fetch failed",
    ]);
  });

  it("counts an email as sent when only recording it fails, and keeps its claim", async () => {
    const store = memoryStore([REMINDER]);
    store.markSent.mockRejectedValueOnce(
      new Error("Recording in membership_emails: 57014 timeout"),
    );
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(options(store, send));

    expect(sent).toHaveLength(1);
    expect(summary.emails.sent.renewal_reminder).toBe(1);
    expect(summary.emails.failed).toBe(0);
    expect(store.release).not.toHaveBeenCalled();
    expect(summary.errors).toEqual([
      "Recording renewal_reminder for profile 00000000-0000-4000-8100-000000000011 as sent (email-1) failed: Recording in membership_emails: 57014 timeout",
    ]);
  });

  it("starts no email after the deadline and leaves the rest for the next run", async () => {
    const store = memoryStore([REMINDER, LAST_REMINDER, LAPSED]);
    const { send, sent } = recordingSender();
    // Each email takes 8 seconds.
    let time = NOW.getTime();
    send.mockImplementation(async (email) => {
      time += 8_000;
      sent.push(email);
      return { id: `email-${sent.length}` };
    });

    const summary = await runDailyJobs(
      options(store, send, { clock: () => time, deadline: NOW.getTime() + 10_000 }),
    );

    expect(sent.map((email) => email.to)).toEqual([
      "bev.grant@example.com",
      "otis.ivy@example.com",
    ]);
    expect(summary.emails.deferred).toBe(1);
    expect(store.claims.size).toBe(2);
    expect(await store.dueEmails(NOW, true)).toEqual([LAPSED]);
  });

  it("still sends the emails when updating the statuses fails", async () => {
    const store = memoryStore([REMINDER]);
    store.refreshStatuses.mockRejectedValueOnce(
      new Error("refresh_membership_statuses: 42501 denied"),
    );
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(options(store, send));

    expect(sent).toHaveLength(1);
    expect(summary.statuses).toEqual({ active: 0, expiring: 0, lapsed: 0 });
    expect(summary.errors).toEqual([
      "Updating the membership statuses failed: refresh_membership_statuses: 42501 denied",
    ]);
  });

  it("reports a failure to find the emails due, without throwing", async () => {
    const store = memoryStore([]);
    store.dueEmails.mockRejectedValueOnce(new Error("due_membership_emails: PGRST202 not found"));
    const { send } = recordingSender();

    const summary = await runDailyJobs(options(store, send));

    expect(send).not.toHaveBeenCalled();
    expect(summary.errors).toEqual([
      "Finding the membership emails due failed: due_membership_emails: PGRST202 not found",
    ]);
  });

  it("goes on to the next email when a claim fails", async () => {
    const store = memoryStore([REMINDER, LAPSED]);
    store.claim.mockRejectedValueOnce(new Error("Claiming in membership_emails: 08006 lost"));
    const { send, sent } = recordingSender();

    const summary = await runDailyJobs(options(store, send));

    expect(sent.map((email) => email.to)).toEqual(["lena.park@example.com"]);
    expect(summary.emails.failed).toBe(1);
    expect(summary.errors).toEqual([
      "Claiming renewal_reminder for profile 00000000-0000-4000-8100-000000000011: Claiming in membership_emails: 08006 lost",
    ]);
  });
});

describe("the database's calendar", () => {
  it("counts days in the Society's time zone, the one the emails show dates in", () => {
    for (const file of [
      "20261126143035_membership_emails.sql",
      // due_membership_emails() as it stands.
      "20261204050700_reminders_wait_for_review.sql",
      "20261221233000_delete_former_members.sql",
    ]) {
      const migration = readFileSync(
        new URL(`../../supabase/migrations/${file}`, import.meta.url),
        "utf8",
      );
      const zones = new Set(
        [...migration.matchAll(/at time zone '([^']+)'/g)].map(([, zone]) => zone),
      );

      expect([...zones], file).toEqual([SOCIETY_TIME_ZONE]);
    }
  });
});
