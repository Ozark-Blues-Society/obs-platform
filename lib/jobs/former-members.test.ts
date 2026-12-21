// @vitest-environment node
// The daily jobs' deletion of former members' records with a fake clock and a store kept in memory.
// Who is due, on which day, and what goes with them is the database's job, tested in
// supabase/tests/former_member_deletion_test.sql; e2e/daily-jobs.spec.ts runs this step against it.
import { describe, expect, it, vi } from "vitest";
import {
  deleteFormerMembers,
  type FormerMembersOptions,
  type FormerMemberStore,
} from "./former-members";

const NOW = new Date("2031-12-15T14:00:00Z");
const ADA = "00000000-0000-4000-8100-000000000021";
const BO = "00000000-0000-4000-8100-000000000022";
const CY = "00000000-0000-4000-8100-000000000023";

/** A store in memory that works like the database: a member is due until they're deleted. */
function memoryStore(due: string[]) {
  const left = new Set(due);
  const store = {
    due: vi.fn<FormerMemberStore["due"]>(async () => [...left]),
    delete: vi.fn<FormerMemberStore["delete"]>(async (profileId) => left.delete(profileId)),
  };
  return store satisfies FormerMemberStore;
}

const run = (store: FormerMemberStore, extra: Partial<FormerMembersOptions> = {}) =>
  deleteFormerMembers({
    now: NOW,
    store,
    deadline: Number.POSITIVE_INFINITY,
    clock: () => NOW.getTime(),
    ...extra,
  });

describe("deleteFormerMembers", () => {
  it("deletes each member due as of the run's time, in the order listed, and counts them", async () => {
    const store = memoryStore([ADA, BO]);

    const summary = await run(store);

    expect(store.due).toHaveBeenCalledExactlyOnceWith(NOW);
    expect(store.delete.mock.calls).toEqual([
      [ADA, NOW],
      [BO, NOW],
    ]);
    expect(summary).toEqual({ deleted: 2, failed: 0, deferred: 0, errors: [] });
    // Again the same day: nobody is due.
    expect(await run(store)).toEqual({ deleted: 0, failed: 0, deferred: 0, errors: [] });
  });

  it("doesn't count a member who renewed after they were listed", async () => {
    const store = memoryStore([ADA, BO]);
    store.delete.mockResolvedValueOnce(false);

    expect(await run(store)).toEqual({ deleted: 1, failed: 0, deferred: 0, errors: [] });
  });

  it("goes on to the next member when one can't be deleted, and tries again on the next run", async () => {
    const store = memoryStore([ADA, BO]);
    store.delete.mockRejectedValueOnce(new Error("delete_former_member: 23503 still referenced"));

    const summary = await run(store);

    expect(summary).toEqual({
      deleted: 1,
      failed: 1,
      deferred: 0,
      errors: [
        `Deleting the records of former member ${ADA} failed, so the next run tries again: delete_former_member: 23503 still referenced`,
      ],
    });

    expect(await run(store)).toEqual({ deleted: 1, failed: 0, deferred: 0, errors: [] });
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
    expect(summary).toEqual({ deleted: 1, failed: 0, deferred: 2, errors: [] });
  });

  it("reports a failure to find who is due, without throwing", async () => {
    const store = memoryStore([ADA]);
    store.due.mockRejectedValueOnce(new Error("former_members_to_delete: PGRST202 not found"));

    expect(await run(store)).toEqual({
      deleted: 0,
      failed: 0,
      deferred: 0,
      errors: [
        "Finding the former members whose records are due to go failed: former_members_to_delete: PGRST202 not found",
      ],
    });
    expect(store.delete).not.toHaveBeenCalled();
  });
});
