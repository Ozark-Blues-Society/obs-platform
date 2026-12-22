// The daily jobs (backlog E-2, decision 0006). Netlify runs them once a day through
// app/api/cron/daily/route.ts. Each run:
//   0. reconciles the Zeffy membership payments (backlog M-5, lib/zeffy/reconcile.ts), when
//      ZEFFY_API_KEY is set: a payment whose webhook never arrived is applied now, before the
//      statuses, emails and MailerLite groups below are worked out;
//   1. brings every membership's status in line with its expiry date (lapsed at expiry, with no
//      grace period; expiring in the last 30 days);
//   2. sends the membership emails due: the renewal reminders 30 and 7 days before a membership
//      ends, unless Site settings' "Zeffy sends renewal reminders" is on (decision 0007), and the
//      lapsed note 14 days after it ended. A member on yearly auto-renew gets a notice that the
//      membership renews by itself instead of a reminder to pay, and a lapsed note that sends them
//      to Zeffy first, to update their card (decision 0021). A member who has paid gets no reminder
//      to pay and no lapsed note while their payment waits on the review list;
//   3. deletes the account and payment records of members whose membership ended more than 5 years
//      ago (decision 0033, lib/jobs/former-members.ts), then the payments with no member paid more
//      than 5 years ago, unless they wait on the review list, and takes the deleted members' names
//      off the gigs they sent, when the website can write to Sanity (decision 0034);
//   4. takes down the classifieds listings whose 60 days are over, reminds posters 5 days before
//      (backlog K-4), and deletes the listings that came down 30 days ago, with their photos
//      (decision 0029, lib/jobs/listings.ts), and the photos of the members deleted in step 3;
//   5. syncs the member groups in MailerLite (backlog E-3, lib/mailerlite/sync.ts), once the
//      statuses are up to date, when MAILERLITE_API_KEY is set. The members deleted in step 3 leave
//      them.
// Which emails are due, on which day, is decided by the database:
// supabase/migrations/20261126143035_membership_emails.sql, and due_membership_emails() as
// 20261130165800_renewal_reminders_setting.sql, 20261204023700_lapsed_note_waits_for_review.sql and
// 20261204050700_reminders_wait_for_review.sql replaced it. Running the job again the same day
// sends nothing twice: each email is claimed in membership_emails before it's sent.
//
// Everything that depends on time takes `now`, so tests run it with a fake clock.

import type { RenewalReminderProps } from "@/emails/_components/renewal";
import type { EmailTemplate } from "@/emails/_lib/template";
import MembershipLapsedEmail from "@/emails/membership-lapsed";
import { renderEmail } from "@/emails/render";
import RenewalFailedEmail from "@/emails/renewal-failed";
import RenewalLastNoticeEmail from "@/emails/renewal-last-notice";
import RenewalLastReminderEmail from "@/emails/renewal-last-reminder";
import RenewalNoticeEmail from "@/emails/renewal-notice";
import RenewalReminderEmail from "@/emails/renewal-reminder";
import type { SendEmail } from "@/lib/email/send";
import type { MailerLiteClient } from "@/lib/mailerlite/client";
import {
  syncMailerLite,
  type MailerLiteStore,
  type MailerLiteSyncCounts,
} from "@/lib/mailerlite/sync";
import type { MembershipLevel } from "@/sanity/schemas/options";
import type { ReconciliationCounts, ReconciliationSummary } from "@/lib/zeffy/reconcile";
import { sendClaimedEmails, type EmailClaims } from "./claimed-emails";
import {
  deleteFormerMembers,
  type FormerMembersSummary,
  type FormerMemberStore,
  type GigSenderStore,
} from "./former-members";
import { runListingJobs, type ListingJobsSummary, type ListingStore } from "./listings";

export const MEMBERSHIP_STATUSES = ["active", "expiring", "lapsed"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const MEMBERSHIP_EMAIL_KINDS = [
  "renewal_reminder",
  "renewal_last_reminder",
  "membership_lapsed",
] as const;
/** public.membership_email_kind: which email it is. */
export type MembershipEmailKind = (typeof MEMBERSHIP_EMAIL_KINDS)[number];

/** An email that is due and that no run has claimed yet (public.due_membership_emails). */
export interface DueMembershipEmail {
  profileId: string;
  kind: MembershipEmailKind;
  /** profiles.expires_at, as the database returned it: the membership end the email is about. */
  expiresAt: string;
  email: string;
  firstName: string | null;
  level: MembershipLevel;
  /**
   * profiles.auto_renew when the email was listed: the membership renews by itself each year. On a
   * lapsed note, it was set to, and the renewal payment failed.
   */
  autoRenew: boolean;
}

/**
 * The template for a due email. All of them take the member's name, level and expiry date. A
 * member on yearly auto-renew gets a notice that the membership renews by itself, never a reminder
 * to pay (decision 0007). Once it has ended without renewing, their lapsed note sends them to Zeffy
 * to update their card, because Zeffy may still be trying the payment (decision 0021); everyone
 * else's has the button to renew on the website.
 */
function templateFor({ kind, autoRenew }: DueMembershipEmail): EmailTemplate<RenewalReminderProps> {
  switch (kind) {
    case "renewal_reminder":
      return autoRenew ? RenewalNoticeEmail : RenewalReminderEmail;
    case "renewal_last_reminder":
      return autoRenew ? RenewalLastNoticeEmail : RenewalLastReminderEmail;
    case "membership_lapsed":
      return autoRenew ? RenewalFailedEmail : MembershipLapsedEmail;
  }
}

/**
 * What the membership jobs read and write, with the claims of the emails (membership_emails).
 * lib/jobs/membership-store.ts keeps it in Supabase.
 */
export interface MembershipStore extends EmailClaims<DueMembershipEmail> {
  /** Sets every membership's status from its expiry date; returns how many moved to each status. */
  refreshStatuses(now: Date): Promise<Partial<Record<MembershipStatus, number>>>;
  /**
   * The emails due at `now` that no run has claimed: with `renewalReminders` false (while Zeffy
   * sends the renewal reminders), only the lapsed notes.
   */
  dueEmails(now: Date, renewalReminders: boolean): Promise<DueMembershipEmail[]>;
}

export interface DailyJobsOptions {
  /** The time of the run, which decides what's due. */
  now: Date;
  store: MembershipStore;
  /** The former members' records (lib/jobs/former-member-store.ts). */
  formerMembers: FormerMemberStore;
  /**
   * The gigs in Sanity, whose deleted senders' names come off (sanity/content/gig-senders.ts). Left
   * out while the website can't write to Sanity (no SANITY_API_WRITE_TOKEN): the names wait.
   */
  gigSenders?: GigSenderStore;
  /** The classifieds listings (lib/jobs/listing-store.ts). */
  listings: ListingStore;
  send: SendEmail;
  /** The site's address, for the links in the emails. */
  siteUrl: string;
  /**
   * No email, nor a former member's deletion or the removal of their name from their gigs, is
   * started after this time (milliseconds since 1970); the rest wait for the next run.
   */
  deadline?: number;
  /** The current time in milliseconds, for the deadline and sent_at. Defaults to Date.now. */
  clock?: () => number;
  /**
   * Site settings' "Zeffy sends renewal reminders" (decision 0007), read once a run
   * (sanity/content/renewal-reminders.ts). While it's true, Zeffy's renewal reminders replace the
   * site's, so the run sends none. When it can't be read, the reminders wait for the next run; the
   * lapsed notes still go.
   */
  zeffySendsRenewalReminders: () => Promise<boolean>;
  /** For the MailerLite group sync. Left out while it's off (no MAILERLITE_API_KEY). */
  mailerLite?: { client: MailerLiteClient; store: MailerLiteStore };
  /**
   * The Zeffy payment reconciliation, run first with its own share of the time
   * (ZEFFY_SHARE_MS). Left out while it's off (no ZEFFY_API_KEY).
   */
  zeffy?: (run: { now: Date; deadline: number }) => Promise<ReconciliationSummary>;
}

/**
 * How long the Zeffy reconciliation may take of a run, at most: Zeffy's answers can be slow, and
 * the emails after it must still go out within the run's time. Its requests stop waiting then too.
 */
export const ZEFFY_SHARE_MS = 5_000;

export interface DailyJobsSummary {
  ranAt: string;
  /** How many memberships moved to each status. */
  statuses: Record<MembershipStatus, number>;
  emails: {
    sent: Record<MembershipEmailKind, number>;
    /** Not sent because of an error (listed in `errors`); the next run tries them again. */
    failed: number;
    /** Claimed by another run going at the same time, which sends them. */
    claimedElsewhere: number;
    /** Not started before the deadline; the next run sends them. */
    deferred: number;
    /**
     * Site settings' "Zeffy sends renewal reminders" as the run read it (true: the site sent no
     * reminders), or null when it couldn't be read (the errors say why).
     */
    zeffySendsRenewalReminders: boolean | null;
  };
  /**
   * The former members whose records were deleted, their names taken off their gigs, and the
   * payments with no member deleted.
   */
  formerMembers: FormerMembersSummary;
  /** The listings taken down and deleted, and the reminders to their posters. */
  listings: ListingJobsSummary;
  /** What the MailerLite group sync did, or "off" without MAILERLITE_API_KEY. */
  mailerLite: MailerLiteSyncCounts | "off";
  /**
   * What the Zeffy reconciliation did, "off" without ZEFFY_API_KEY, or "failed" when the step
   * itself threw (the error says why).
   */
  zeffy: ReconciliationCounts | "off" | "failed";
  /** What went wrong, for the logs. Profile and listing ids, never addresses. */
  errors: string[];
}

const zeros = <Key extends string>(keys: readonly Key[]) =>
  Object.fromEntries(keys.map((key) => [key, 0])) as Record<Key, number>;

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The key Resend uses to recognize a repeat of this email (see OutgoingEmail.idempotencyKey). It
 * names the claim's row, so a retry of the same email within 24 hours is never delivered twice.
 */
export function idempotencyKey(email: DueMembershipEmail): string {
  return `${email.kind}/${email.profileId}/${email.expiresAt}`;
}

/** Runs the daily jobs once. Never throws: what failed is in the summary's `errors`. */
export async function runDailyJobs(options: DailyJobsOptions): Promise<DailyJobsSummary> {
  const summary: DailyJobsSummary = {
    ranAt: options.now.toISOString(),
    statuses: zeros(MEMBERSHIP_STATUSES),
    emails: {
      sent: zeros(MEMBERSHIP_EMAIL_KINDS),
      failed: 0,
      claimedElsewhere: 0,
      deferred: 0,
      zeffySendsRenewalReminders: null,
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
  };

  if (options.zeffy) {
    const clock = options.clock ?? Date.now;
    const deadline = Math.min(
      options.deadline ?? Number.POSITIVE_INFINITY,
      clock() + ZEFFY_SHARE_MS,
    );
    try {
      // Every member it changes is synced by the MailerLite step below, so changedProfiles can go.
      const { errors, changedProfiles, ...counts } = await options.zeffy({
        now: options.now,
        deadline,
      });
      void changedProfiles;
      summary.zeffy = counts;
      summary.errors.push(...errors);
    } catch (error) {
      summary.zeffy = "failed";
      summary.errors.push(`Reconciling the Zeffy payments failed: ${describeError(error)}`);
    }
  }

  try {
    const moved = await options.store.refreshStatuses(options.now);
    for (const status of MEMBERSHIP_STATUSES) summary.statuses[status] = moved[status] ?? 0;
  } catch (error) {
    summary.errors.push(`Updating the membership statuses failed: ${describeError(error)}`);
  }

  try {
    await sendMembershipEmails(options, summary);
  } catch (error) {
    summary.errors.push(`Finding the membership emails due failed: ${describeError(error)}`);
  }

  // Within what's left of the run's time; it never throws. Before the next two steps, which delete
  // the photos it notes and take the people it deletes out of the MailerLite groups.
  const { errors: formerMemberErrors, ...formerMembers } = await deleteFormerMembers({
    now: options.now,
    store: options.formerMembers,
    gigSenders: options.gigSenders,
    deadline: options.deadline ?? Number.POSITIVE_INFINITY,
    clock: options.clock ?? Date.now,
  });
  summary.formerMembers = formerMembers;
  summary.errors.push(...formerMemberErrors);

  // Within what's left of the run's time; it never throws.
  const { errors: listingErrors, ...listings } = await runListingJobs({
    now: options.now,
    store: options.listings,
    send: options.send,
    siteUrl: options.siteUrl,
    deadline: options.deadline ?? Number.POSITIVE_INFINITY,
    clock: options.clock ?? Date.now,
  });
  summary.listings = listings;
  summary.errors.push(...listingErrors);

  if (options.mailerLite) {
    // Within what's left of the run's time; it never throws.
    const { errors, ...counts } = await syncMailerLite({
      ...options.mailerLite,
      deadline: options.deadline,
      clock: options.clock,
    });
    summary.mailerLite = counts;
    summary.errors.push(...errors);
  }

  return summary;
}

async function sendMembershipEmails(options: DailyJobsOptions, summary: DailyJobsSummary) {
  const { store, send, siteUrl, deadline = Number.POSITIVE_INFINITY, clock = Date.now } = options;
  // Unread, the setting holds the reminders back: a day late (they stay due for days) beats sending
  // them beside Zeffy's.
  try {
    summary.emails.zeffySendsRenewalReminders = await options.zeffySendsRenewalReminders();
  } catch (error) {
    summary.errors.push(
      `Reading Site settings' "Zeffy sends renewal reminders" failed, so the renewal reminders wait for the next run: ${describeError(error)}`,
    );
  }
  const due = await store.dueEmails(
    options.now,
    summary.emails.zeffySendsRenewalReminders === false,
  );

  const { sent, errors, ...counts } = await sendClaimedEmails({
    due,
    claims: store,
    send,
    deadline,
    clock,
    label: (email) => `${email.kind} for profile ${email.profileId}`,
    email: async (email) => ({
      to: email.email,
      ...(await renderEmail(templateFor(email), {
        siteUrl,
        firstName: email.firstName,
        level: email.level,
        expiresAt: email.expiresAt,
      })),
      idempotencyKey: idempotencyKey(email),
    }),
  });
  for (const email of sent) summary.emails.sent[email.kind] += 1;
  Object.assign(summary.emails, counts);
  summary.errors.push(...errors);
}
