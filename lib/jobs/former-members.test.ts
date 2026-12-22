// @vitest-environment node
// The daily jobs' deletion of former members' records with a fake clock and a store kept in memory.
// Who is due, on which day, and what goes with them is the database's job, tested in
// supabase/tests/former_member_deletion_test.sql and payments_without_member_test.sql;
// e2e/daily-jobs.spec.ts runs this step against it, and against a stand-in for Sanity.
import { describe, expect, it, vi } from "vitest";
import {
  deleteFormerMembers,
  type FormerMembersOptions,
  type FormerMemberStore,
  type GigSenderStore,
} from "./former-members";

const NOW = new Date("2031-12-15T14:00:00Z");
const ADA = "00000000-0000-4000-8100-000000000021";
const BO = "00000000-0000-4000-8100-000000000022";
const CY = "00000000-0000-4000-8100-000000000023";

/**
 * A store in memory that works like the database: a member is due until they're deleted, and each
 * deletion notes them for their gigs. `noted` holds any an earlier run left.
 */
function memoryStore(due: string[], noted: string[] = []) {
  const left = new Set(due);
  const notes = new Set(noted);
  const store = {
    due: vi.fn<FormerMemberStore["due"]>(async () => [...left]),
    delete: vi.fn<FormerMemberStore["delete"]>(async (profileId) => {
      if (!left.delete(profileId)) return false;
      notes.add(profileId);
      return true;
    }),
    deletePaymentsWithoutMember: vi.fn<FormerMemberStore["deletePaymentsWithoutMember"]>(
      async () => 0,
    ),
    notedGigSenders: vi.fn<FormerMemberStore["notedGigSenders"]>(async () => [...notes]),
    forgetGigSender: vi.fn<FormerMemberStore["forgetGigSender"]>(async (profileId) => {
      notes.delete(profileId);
    }),
    notes,
  };
  return store satisfies FormerMemberStore;
}

/** Gigs in memory: how many copies of events each member's name is on. */
function gigStore(sent: Record<string, number>) {
  const named = new Map(Object.entries(sent));
  const store = {
    remove: vi.fn<GigSenderStore["remove"]>(async (profileId) => {
      const copies = named.get(profileId) ?? 0;
      named.delete(profileId);
      return copies;
    }),
    named,
  };
  return store satisfies GigSenderStore;
}

const run = (store: FormerMemberStore, extra: Partial<FormerMembersOptions> = {}) =>
  deleteFormerMembers({
    now: NOW,
    store,
    deadline: Number.POSITIVE_INFINITY,
    clock: () => NOW.getTime(),
    ...extra,
  });

/** A summary with nothing done but what's given. */
const nothing = { deleted: 0, failed: 0, deferred: 0, paymentsWithoutMember: 0, gigNames: "off" };
const noGigNames = { removed: 0, failed: 0, deferred: 0 };

describe("deleteFormerMembers", () => {
  it("deletes each member due as of the run's time, in the order listed, and counts them", async () => {
    const store = memoryStore([ADA, BO]);

    const summary = await run(store);

    expect(store.due).toHaveBeenCalledExactlyOnceWith(NOW);
    expect(store.delete.mock.calls).toEqual([
      [ADA, NOW],
      [BO, NOW],
    ]);
    expect(summary).toEqual({ ...nothing, deleted: 2, errors: [] });
    // Again the same day: nobody is due.
    expect(await run(store)).toEqual({ ...nothing, errors: [] });
  });

  it("doesn't count a member who renewed after they were listed", async () => {
    const store = memoryStore([ADA, BO]);
    store.delete.mockResolvedValueOnce(false);

    expect(await run(store)).toEqual({ ...nothing, deleted: 1, errors: [] });
  });

  it("goes on to the next member when one can't be deleted, and tries again on the next run", async () => {
    const store = memoryStore([ADA, BO]);
    store.delete.mockRejectedValueOnce(new Error("delete_former_member: 23503 still referenced"));

    const summary = await run(store);

    expect(summary).toEqual({
      ...nothing,
      deleted: 1,
      failed: 1,
      errors: [
        `Deleting the records of former member ${ADA} failed, so the next run tries again: delete_former_member: 23503 still referenced`,
      ],
    });

    expect(await run(store)).toEqual({ ...nothing, deleted: 1, errors: [] });
    expect(store.delete).toHaveBeenLastCalledWith(ADA, NOW);
  });

  it("starts no deletion after the deadline and leaves the rest for the next run", async () => {
    const store = memoryStore([ADA, BO, CY]);
    let time = NOW.getTime();
    store.delete.mockImplementationOnce(async () => {
      time += 5_000;
      return true;
    });

    const summary = await run(store, { clock: () => time, deadline: NOW.getTime() + 5_000 });

    expect(store.delete).toHaveBeenCalledExactlyOnceWith(ADA, NOW);
    expect(summary).toEqual({ ...nothing, deleted: 1, deferred: 2, errors: [] });
  });

  it("reports a failure to find who is due, without throwing", async () => {
    const store = memoryStore([ADA]);
    store.due.mockRejectedValueOnce(new Error("former_members_to_delete: PGRST202 not found"));

    expect(await run(store)).toEqual({
      ...nothing,
      errors: [
        "Finding the former members whose records are due to go failed: former_members_to_delete: PGRST202 not found",
      ],
    });
    expect(store.delete).not.toHaveBeenCalled();
  });

  describe("the payments with no member", () => {
    it("deletes those due as of the run's time once, after the members, and counts them", async () => {
      const store = memoryStore([ADA]);
      store.deletePaymentsWithoutMember.mockResolvedValueOnce(2);

      expect(await run(store)).toEqual({
        ...nothing,
        deleted: 1,
        paymentsWithoutMember: 2,
        errors: [],
      });
      expect(store.deletePaymentsWithoutMember).toHaveBeenCalledExactlyOnceWith(NOW);
      expect(store.deletePaymentsWithoutMember.mock.invocationCallOrder[0]).toBeGreaterThan(
        store.delete.mock.invocationCallOrder[0],
      );
    });

    it("deletes them even when the time is up: it's one statement", async () => {
      const store = memoryStore([ADA]);
      store.deletePaymentsWithoutMember.mockResolvedValueOnce(1);

      expect(await run(store, { deadline: NOW.getTime() })).toEqual({
        ...nothing,
        deferred: 1,
        paymentsWithoutMember: 1,
        errors: [],
      });
    });

    it("deletes them when finding the members due failed, and reports their own failure without throwing", async () => {
      const store = memoryStore([]);
      store.due.mockRejectedValueOnce(new Error("former_members_to_delete: 57014 timeout"));
      store.deletePaymentsWithoutMember.mockRejectedValueOnce(
        new Error("delete_payments_without_member: 57014 timeout"),
      );

      expect((await run(store)).errors).toEqual([
        "Finding the former members whose records are due to go failed: former_members_to_delete: 57014 timeout",
        "Deleting the payments with no member paid more than 5 years ago failed: delete_payments_without_member: 57014 timeout",
      ]);
      expect(store.deletePaymentsWithoutMember).toHaveBeenCalledOnce();
    });
  });

  describe("the deleted members' names on gigs", () => {
    it("are left in the notes, untouched, while the website can't write to Sanity", async () => {
      const store = memoryStore([ADA]);

      expect(await run(store)).toEqual({ ...nothing, deleted: 1, gigNames: "off", errors: [] });
      expect(store.notedGigSenders).not.toHaveBeenCalled();
      expect([...store.notes]).toEqual([ADA]);
    });

    it("come off for each member deleted on this run, and any an earlier run left, after the deletions", async () => {
      // CY's deletion an earlier run noted; BO sent no gigs.
      const store = memoryStore([ADA, BO], [CY]);
      const gigSenders = gigStore({ [ADA]: 2, [CY]: 1 });

      const summary = await run(store, { gigSenders });

      expect(gigSenders.remove.mock.calls).toEqual([[CY], [ADA], [BO]]);
      expect(gigSenders.remove.mock.invocationCallOrder[0]).toBeGreaterThan(
        store.delete.mock.invocationCallOrder.at(-1)!,
      );
      expect(summary).toEqual({
        ...nothing,
        deleted: 2,
        gigNames: { removed: 2, failed: 0, deferred: 0 },
        errors: [],
      });
      expect(gigSenders.named.size).toBe(0);
      // Each note goes once its gigs no longer name them, BO's too.
      expect(store.forgetGigSender.mock.calls).toEqual([[CY], [ADA], [BO]]);
      expect(store.notes.size).toBe(0);
      expect(await run(store, { gigSenders })).toEqual({
        ...nothing,
        gigNames: noGigNames,
        errors: [],
      });
    });

    it("stay noted when Sanity fails, for the next run to take off", async () => {
      const store = memoryStore([ADA, BO]);
      const gigSenders = gigStore({ [ADA]: 1, [BO]: 1 });
      gigSenders.remove.mockRejectedValueOnce(new Error("Request timed out after 3000ms"));

      const summary = await run(store, { gigSenders });

      expect(summary).toEqual({
        ...nothing,
        deleted: 2,
        gigNames: { removed: 1, failed: 1, deferred: 0 },
        errors: [
          `Taking former member ${ADA}'s name off the gigs they sent failed, so the next run tries again: Request timed out after 3000ms`,
        ],
      });
      expect(store.forgetGigSender.mock.calls).toEqual([[BO]]);
      expect([...store.notes]).toEqual([ADA]);

      expect(await run(store, { gigSenders })).toEqual({
        ...nothing,
        gigNames: { removed: 1, failed: 0, deferred: 0 },
        errors: [],
      });
      expect(store.notes.size).toBe(0);
    });

    it("stay noted when the note can't be deleted, and the next run finds nothing left to take off", async () => {
      const store = memoryStore([ADA]);
      const gigSenders = gigStore({ [ADA]: 1 });
      store.forgetGigSender.mockRejectedValueOnce(
        new Error("Deleting from gig_sender_removals: 57014 timeout"),
      );

      expect((await run(store, { gigSenders })).gigNames).toEqual({
        removed: 0,
        failed: 1,
        deferred: 0,
      });
      expect([...store.notes]).toEqual([ADA]);

      expect((await run(store, { gigSenders })).gigNames).toEqual(noGigNames);
      expect(gigSenders.remove).toHaveBeenLastCalledWith(ADA);
      expect(store.notes.size).toBe(0);
    });

    it("start no removal after the deadline, and wait for the next run", async () => {
      const store = memoryStore([], [ADA, BO, CY]);
      const gigSenders = gigStore({ [ADA]: 1, [BO]: 1, [CY]: 1 });
      let time = NOW.getTime();
      gigSenders.remove.mockImplementationOnce(async () => {
        time += 5_000;
        return 1;
      });

      const summary = await run(store, {
        gigSenders,
        clock: () => time,
        deadline: NOW.getTime() + 5_000,
      });

      expect(gigSenders.remove).toHaveBeenCalledExactlyOnceWith(ADA);
      expect(summary.gigNames).toEqual({ removed: 1, failed: 0, deferred: 2 });
      expect([...store.notes]).toEqual([BO, CY]);
    });

    it("report a failure to read the notes, without throwing", async () => {
      const store = memoryStore([ADA]);
      const gigSenders = gigStore({ [ADA]: 1 });
      store.notedGigSenders.mockRejectedValueOnce(
        new Error("Reading gig_sender_removals: PGRST205 not found"),
      );

      expect(await run(store, { gigSenders })).toEqual({
        ...nothing,
        deleted: 1,
        gigNames: noGigNames,
        errors: [
          "Finding the deleted members whose names are to come off their gigs failed: Reading gig_sender_removals: PGRST205 not found",
        ],
      });
      expect(gigSenders.remove).not.toHaveBeenCalled();
    });
  });
});
