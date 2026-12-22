// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GIGS_PER_DAY, SECONDS_BETWEEN_GIGS, VENUE_EVENTS_PER_DAY } from "./gig-state";

const MEMBER_ID = "00000000-0000-4000-8100-000000000019";

// A stand-in for the service-role client: what it was asked, and what it answers.
const db = vi.hoisted(() => ({
  calls: [] as unknown[][],
  answer: { data: null as unknown, error: null as { code: string; message: string } | null },
  deleteError: null as { code: string } | null,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: unknown) => {
      db.calls.push(["rpc", name, args]);
      return db.answer;
    },
    from: (table: string) => ({
      delete: () => ({
        eq: async (column: string, value: unknown) => {
          db.calls.push(["delete", table, column, value]);
          return { error: db.deleteError };
        },
      }),
    }),
  }),
}));

const { forgetGigSubmission, recordGigSubmission } = await import("./gig-limits");

beforeEach(() => {
  Object.assign(db, { calls: [], answer: { data: 41, error: null }, deleteError: null });
});

describe("recordGigSubmission", () => {
  it("records the member's gig under the pace's limits, and gives back the record's id", async () => {
    expect(await recordGigSubmission(MEMBER_ID, null)).toEqual({ recorded: 41 });
    expect(db.calls).toEqual([
      [
        "rpc",
        "record_gig_submission",
        {
          p_profile_id: MEMBER_ID,
          p_min_seconds: SECONDS_BETWEEN_GIGS,
          p_daily_limit: GIGS_PER_DAY,
        },
      ],
    ]);
    expect([SECONDS_BETWEEN_GIGS, GIGS_PER_DAY]).toEqual([30, 10]);
  });

  it("records a venue director's event for that venue, under its own limit for the day", async () => {
    expect(await recordGigSubmission(MEMBER_ID, "venue-riverside")).toEqual({ recorded: 41 });
    expect(db.calls).toEqual([
      [
        "rpc",
        "record_gig_submission",
        {
          p_profile_id: MEMBER_ID,
          p_min_seconds: SECONDS_BETWEEN_GIGS,
          p_daily_limit: VENUE_EVENTS_PER_DAY,
          p_venue_id: "venue-riverside",
        },
      ],
    ]);
    expect(VENUE_EVENTS_PER_DAY).toBe(25);
  });

  it.each([
    ["OB401", "too-soon"],
    ["OB402", "day-full"],
  ])("says which limit refused the gig (%s)", async (code, refused) => {
    db.answer = { data: null, error: { code, message: "refused" } };
    expect(await recordGigSubmission(MEMBER_ID, null)).toEqual({ refused });
    expect(await recordGigSubmission(MEMBER_ID, "venue-riverside")).toEqual({ refused });
  });

  it("throws on any other failure, or an answer that isn't an id", async () => {
    db.answer = { data: null, error: { code: "PGRST301", message: "down" } };
    await expect(recordGigSubmission(MEMBER_ID, null)).rejects.toThrow(
      "Recording the gig failed: PGRST301 down",
    );
    // A refusal's code from another function isn't one of these limits.
    db.answer = { data: null, error: { code: "OB301", message: "newsletter" } };
    await expect(recordGigSubmission(MEMBER_ID, null)).rejects.toThrow("OB301");
    db.answer = { data: "41", error: null };
    await expect(recordGigSubmission(MEMBER_ID, null)).rejects.toThrow("Recording the gig failed");
  });
});

describe("forgetGigSubmission", () => {
  it("deletes the record by its id", async () => {
    await forgetGigSubmission(41);
    expect(db.calls).toEqual([["delete", "gig_submissions", "id", 41]]);
  });

  it("logs a failure rather than throwing it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    db.deleteError = { code: "PGRST000" };
    await expect(forgetGigSubmission(41)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      "Taking back the record of an unsaved gig failed:",
      "PGRST000",
    );
  });
});
