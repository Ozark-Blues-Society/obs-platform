// The daily jobs' deletion of former members' records (decisions 0033 and 0034), which
// runDailyJobs() (lib/jobs/daily.ts) runs after the membership emails. Each run:
//   1. deletes the account and payments of each member whose membership ended more than 5 years
//      ago. Each member is deleted on their own, all or nothing, so one whose deletion fails holds
//      up no one else and is due again the next day;
//   2. deletes the payments with no member (closed as unmatched on Payment review, or whose
//      member's account was deleted by hand) paid more than 5 years ago, except those still waiting
//      on the review list;
//   3. takes the deleted members' names off the gigs they sent, in Sanity. The events stay. Each
//      deletion in step 1 notes the account in the same transaction, and the note goes once no
//      event names them, so a name that fails, or waits for the next run's time, isn't forgotten.
// Who and what is due is decided by the database:
// supabase/migrations/20261221233000_delete_former_members.sql, and
// 20261222020000_five_year_deletion_details.sql for steps 2 and 3.

/** What the step reads and writes. lib/jobs/former-member-store.ts keeps it in Supabase. */
export interface FormerMemberStore {
  /** The members whose records are due to go at `now`, as profile ids, the longest ended first. */
  due(now: Date): Promise<string[]>;
  /**
   * Deletes one member's payments and account, and notes the account for notedGigSenders(). False
   * when they aren't due any more (a payment has renewed them since `due`, say) or are gone;
   * nothing changes then.
   */
  delete(profileId: string, now: Date): Promise<boolean>;
  /**
   * Deletes the payments with no member paid more than 5 years before `now`, except those waiting
   * on the review list; returns how many.
   */
  deletePaymentsWithoutMember(now: Date): Promise<number>;
  /**
   * The deleted members whose name may still be on gigs they sent, as profile ids, the longest
   * noted first. At most 50 at a time.
   */
  notedGigSenders(): Promise<string[]>;
  /** Forgets one of them, once no gig names them. */
  forgetGigSender(profileId: string): Promise<void>;
}

/** The gigs in Sanity. sanity/content/gig-senders.ts keeps it. */
export interface GigSenderStore {
  /**
   * Takes "Submitted by" off every event the account `profileId` sent: its draft, its published
   * copy and any version in a release. Returns how many it changed, 0 when none names them. Throws
   * when it can't finish, and the next run tries again.
   */
  remove(profileId: string): Promise<number>;
}

export interface FormerMembersOptions {
  /** The time of the run, which decides who's due. */
  now: Date;
  store: FormerMemberStore;
  /**
   * The gigs, or nothing while the website can't write to Sanity (no SANITY_API_WRITE_TOKEN): the
   * names then wait in the notes.
   */
  gigSenders?: GigSenderStore;
  /**
   * No deletion, nor a name's removal, is started after this time (milliseconds since 1970); the
   * rest wait for the next run.
   */
  deadline: number;
  /** The current time in milliseconds, for the deadline. */
  clock: () => number;
}

export interface FormerMembersSummary {
  /** How many former members' records were deleted. */
  deleted: number;
  /** Not deleted because of an error (listed in `errors`); the next run tries them again. */
  failed: number;
  /** Not started before the deadline; the next run deletes them. */
  deferred: number;
  /** How many payments with no member were deleted, 5 years after they were paid. */
  paymentsWithoutMember: number;
  /**
   * The names taken off gigs, of the members deleted on this run and any an earlier one left: how
   * many came off, how many members' gigs failed (listed in `errors`) and how many members wait for
   * the next run's time. A run reads 50 members at most, and any beyond those aren't counted. "off"
   * while the website can't write to Sanity.
   */
  gigNames: { removed: number; failed: number; deferred: number } | "off";
}

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Deletes the records due once. Never throws: what failed is in `errors` (profile ids, never names
 * or addresses).
 */
export async function deleteFormerMembers(
  options: FormerMembersOptions,
): Promise<FormerMembersSummary & { errors: string[] }> {
  const { now, store, gigSenders, deadline, clock } = options;
  const summary: FormerMembersSummary & { errors: string[] } = {
    deleted: 0,
    failed: 0,
    deferred: 0,
    paymentsWithoutMember: 0,
    gigNames: "off",
    errors: [],
  };

  let due: string[] = [];
  try {
    due = await store.due(now);
  } catch (error) {
    summary.errors.push(
      `Finding the former members whose records are due to go failed: ${describeError(error)}`,
    );
  }

  for (const [index, profileId] of due.entries()) {
    if (clock() >= deadline) {
      summary.deferred = due.length - index;
      break;
    }
    try {
      if (await store.delete(profileId, now)) summary.deleted += 1;
    } catch (error) {
      summary.failed += 1;
      summary.errors.push(
        `Deleting the records of former member ${profileId} failed, so the next run tries again: ${describeError(error)}`,
      );
    }
  }

  // One statement, so not held to the deadline.
  try {
    summary.paymentsWithoutMember = await store.deletePaymentsWithoutMember(now);
  } catch (error) {
    summary.errors.push(
      `Deleting the payments with no member paid more than 5 years ago failed: ${describeError(error)}`,
    );
  }

  if (gigSenders) {
    const gigNames = { removed: 0, failed: 0, deferred: 0 };
    summary.gigNames = gigNames;
    let noted: string[] = [];
    try {
      noted = await store.notedGigSenders();
    } catch (error) {
      summary.errors.push(
        `Finding the deleted members whose names are to come off their gigs failed: ${describeError(error)}`,
      );
    }
    for (const [index, profileId] of noted.entries()) {
      if (clock() >= deadline) {
        gigNames.deferred = noted.length - index;
        break;
      }
      try {
        const changed = await gigSenders.remove(profileId);
        await store.forgetGigSender(profileId);
        if (changed > 0) gigNames.removed += 1;
      } catch (error) {
        gigNames.failed += 1;
        summary.errors.push(
          `Taking former member ${profileId}'s name off the gigs they sent failed, so the next run tries again: ${describeError(error)}`,
        );
      }
    }
  }
  return summary;
}
