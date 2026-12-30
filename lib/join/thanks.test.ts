import { describe, expect, it } from "vitest";
import {
  BASELINE_KEY,
  BASELINE_MAX_AGE_MS,
  clearBaseline,
  parseMembershipStatus,
  readBaseline,
  recordedMembership,
  saveBaseline,
  type MembershipStatus,
} from "./thanks";

// Noon in the Ozarks on December 31, 2026 (Central Standard Time, UTC-6).
const NOW = new Date("2026-12-31T18:00:00Z");
const NEVER_PAID: MembershipStatus = { level: null, expiresAt: null };
const LAPSED: MembershipStatus = { level: "individual", expiresAt: "2026-10-01T05:00:00Z" };
const ENDING: MembershipStatus = { level: "individual", expiresAt: "2027-01-10T06:00:00Z" };

describe("recordedMembership", () => {
  it("is null until the membership is active", () => {
    expect(recordedMembership(NEVER_PAID, NEVER_PAID, NOW)).toBeNull();
    expect(recordedMembership(LAPSED, LAPSED, NOW)).toBeNull();
    // An end date without a level isn't a membership (activeLevel() agrees).
    expect(
      recordedMembership(NEVER_PAID, { level: null, expiresAt: "2027-12-31T06:00:00Z" }, NOW),
    ).toBeNull();
    expect(recordedMembership(NEVER_PAID, { level: "artist", expiresAt: "soon" }, NOW)).toBeNull();
  });

  it("is the new membership once a first payment or a renewal after it ended is recorded", () => {
    const paid: MembershipStatus = { level: "artist", expiresAt: "2027-12-31T18:00:00Z" };
    expect(recordedMembership(NEVER_PAID, paid, NOW)).toEqual(paid);
    expect(recordedMembership(LAPSED, paid, NOW)).toEqual(paid);
  });

  it("waits for the end date or the level to change for a member who is still active", () => {
    // Nothing recorded yet.
    expect(recordedMembership(ENDING, ENDING, NOW)).toBeNull();
    // A renewal: the end date moves a year on.
    const renewed = { level: "individual", expiresAt: "2028-01-10T06:00:00Z" } as const;
    expect(recordedMembership(ENDING, renewed, NOW)).toEqual(renewed);
    // Another level on the same day, by whatever rule M-5 applies.
    const upgraded = { level: "artist", expiresAt: ENDING.expiresAt } as const;
    expect(recordedMembership(ENDING, upgraded, NOW)).toEqual(upgraded);
    // An earlier end date isn't a payment.
    const earlier = { level: "individual", expiresAt: "2027-01-05T06:00:00Z" } as const;
    expect(recordedMembership(ENDING, earlier, NOW)).toBeNull();
  });

  it("compares end dates as instants, not as text", () => {
    const sameInstant = { level: "individual", expiresAt: "2027-01-10T00:00:00-06:00" } as const;
    expect(recordedMembership(ENDING, sameInstant, NOW)).toBeNull();
  });
});

describe("parseMembershipStatus", () => {
  it("accepts the status route's answers", () => {
    expect(parseMembershipStatus(NEVER_PAID)).toEqual(NEVER_PAID);
    expect(parseMembershipStatus(ENDING)).toEqual(ENDING);
  });

  it("refuses anything else", () => {
    for (const value of [
      null,
      "active",
      { level: "family", expiresAt: null },
      { level: "artist", expiresAt: 20270101 },
      { error: "Sign in to check your membership." },
    ]) {
      expect(parseMembershipStatus(value), JSON.stringify(value)).toBeNull();
    }
  });
});

describe("saveBaseline, readBaseline and clearBaseline", () => {
  const MEMBER = "00000000-0000-4000-8100-000000000001";

  function memoryStorage() {
    const items = new Map<string, string>();
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
  }

  it("keeps the member's membership for a few hours", () => {
    const storage = memoryStorage();
    saveBaseline(storage, MEMBER, ENDING, NOW);
    expect(readBaseline(storage, MEMBER, NOW)).toEqual(ENDING);
    const later = new Date(NOW.getTime() + BASELINE_MAX_AGE_MS);
    expect(readBaseline(storage, MEMBER, later)).toEqual(ENDING);
    expect(readBaseline(storage, MEMBER, new Date(later.getTime() + 1))).toBeNull();
    clearBaseline(storage);
    expect(readBaseline(storage, MEMBER, NOW)).toBeNull();
  });

  it("gives nothing for another member, a time in the future or something unreadable", () => {
    const storage = memoryStorage();
    saveBaseline(storage, MEMBER, NEVER_PAID, NOW);
    expect(readBaseline(storage, "00000000-0000-4000-8100-000000000002", NOW)).toBeNull();
    expect(readBaseline(storage, MEMBER, new Date(NOW.getTime() - 1))).toBeNull();
    for (const saved of [
      "{",
      "null",
      '"text"',
      JSON.stringify({ memberId: MEMBER, level: "artist" }),
    ]) {
      storage.items.set(BASELINE_KEY, saved);
      expect(readBaseline(storage, MEMBER, NOW), saved).toBeNull();
    }
    storage.items.set(BASELINE_KEY, JSON.stringify({ memberId: MEMBER, savedAt: NOW.getTime() }));
    expect(readBaseline(storage, MEMBER, NOW)).toBeNull();
  });

  it("carries on when storage refuses", () => {
    const refusing = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(() => saveBaseline(refusing, MEMBER, ENDING, NOW)).not.toThrow();
    expect(readBaseline(refusing, MEMBER, NOW)).toBeNull();
    expect(() => clearBaseline(refusing)).not.toThrow();
  });
});
