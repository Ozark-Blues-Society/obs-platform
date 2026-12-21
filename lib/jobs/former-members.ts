// The daily jobs' deletion of former members' records (decision 0033), which runDailyJobs()
// (lib/jobs/daily.ts) runs after the membership emails: a member's account and payments go 5 years
// after their membership ends. Who is due, and what goes with them, is decided by the database:
// supabase/migrations/20261221233000_delete_former_members.sql. Each member is deleted on their own,
// all or nothing, so one whose deletion fails holds up no one else and is due again the next day.

/** What the step reads and writes. lib/jobs/former-member-store.ts keeps it in Supabase. */
export interface FormerMemberStore {
  /** The members whose records are due to go at `now`, as profile ids, the longest ended first. */
  due(now: Date): Promise<string[]>;
  /**
   * Deletes one member's payments and account. False when they aren't due any more (a payment has
   * renewed them since `due`, say) or are gone; nothing changes then.
   */
  delete(profileId: string, now: Date): Promise<boolean>;
}

export interface FormerMembersOptions {
  /** The time of the run, which decides who's due. */
  now: Date;
  store: FormerMemberStore;
  /**
   * No deletion is started after this time (milliseconds since 1970); the rest wait for the next
   * run.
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
}

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Deletes the records due once. Never throws: what failed is in `errors` (profile ids, never names
 * or addresses).
 */
export async function deleteFormerMembers(
  options: FormerMembersOptions,
): Promise<FormerMembersSummary & { errors: string[] }> {
  const { now, store, deadline, clock } = options;
  const summary: FormerMembersSummary & { errors: string[] } = {
    deleted: 0,
    failed: 0,
    deferred: 0,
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
  return summary;
}
