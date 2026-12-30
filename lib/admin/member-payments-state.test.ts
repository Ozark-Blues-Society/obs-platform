import { describe, expect, it } from "vitest";
import { readZeffyProblem } from "@/lib/zeffy/offline-problems";
import {
  RECORD_MESSAGES,
  formatCents,
  isOfflineKind,
  levelWithDues,
  memberPath,
  paidOnRange,
  readPaidOn,
  recordedMessage,
  zeffyErrorMessage,
  zeffyOutcomeMessage,
} from "./member-payments-state";

// Monday, November 30, 2026, 9:00 Central.
const NOW = new Date("2026-11-30T15:00:00Z");

describe("memberPath", () => {
  it("is the member's page under the members screen", () => {
    expect(memberPath("00000000-0000-4000-8100-000000000006")).toBe(
      "/admin/members/00000000-0000-4000-8100-000000000006",
    );
    expect(memberPath("a/b?c")).toBe("/admin/members/a%2Fb%3Fc");
  });
});

describe("isOfflineKind", () => {
  it("is check or cash", () => {
    expect(isOfflineKind("check")).toBe(true);
    expect(isOfflineKind("cash")).toBe(true);
    expect(isOfflineKind("zeffy")).toBe(false);
    expect(isOfflineKind(null)).toBe(false);
  });
});

describe("formatCents", () => {
  it("writes an amount in dollars", () => {
    expect(formatCents(5000)).toBe("$50.00");
    expect(formatCents(50000, "usd")).toBe("$500.00");
  });
});

describe("levelWithDues", () => {
  it("names the level with the dues it's recorded at", () => {
    expect(levelWithDues("individual")).toBe("Individual ($30 a year)");
    expect(levelWithDues("sponsor")).toBe("Sponsor ($500 a year)");
  });
});

describe("paidOnRange and readPaidOn", () => {
  it("allow a year back to today, on the Society's calendar", () => {
    expect(paidOnRange(NOW)).toEqual({ min: "2025-11-30", max: "2026-11-30" });
    // 10:30 p.m. Central on November 30 is December 1 in UTC: still the 30th for the Society.
    expect(paidOnRange(new Date("2026-12-01T04:30:00Z")).max).toBe("2026-11-30");
  });

  it.each([
    ["today", "2026-11-30"],
    ["a year ago", "2025-11-30"],
    ["a day in between, with spaces around it", " 2026-03-01 "],
  ])("accept %s", (_what, value) => {
    expect(readPaidOn(value, NOW)).toEqual({ paidOn: value.trim() });
  });

  it.each([
    ["nothing", "", RECORD_MESSAGES.paidOnMissing],
    ["another format", "11/30/2026", RECORD_MESSAGES.paidOnMissing],
    ["a day that doesn't exist", "2026-02-30", RECORD_MESSAGES.paidOnMissing],
    ["not text", null, RECORD_MESSAGES.paidOnMissing],
    ["tomorrow", "2026-12-01", RECORD_MESSAGES.paidOnFuture],
    ["more than a year ago", "2025-11-29", RECORD_MESSAGES.paidOnTooOld],
  ])("refuse %s", (_what, value, problem) => {
    expect(readPaidOn(value, NOW)).toEqual({ problem });
  });
});

describe("readZeffyProblem", () => {
  it("reads payments.zeffy_error back", () => {
    expect(readZeffyProblem(null)).toBeNull();
    expect(readZeffyProblem("not_verified")).toEqual({ problem: "not_verified", detail: null });
    expect(readZeffyProblem("refused: HTTP 422 missing_required_answers")).toEqual({
      problem: "refused",
      detail: "HTTP 422 missing_required_answers",
    });
    expect(readZeffyProblem("unconfirmed: HTTP 502")).toEqual({
      problem: "unconfirmed",
      detail: "HTTP 502",
    });
    // Something it doesn't know is shown as Zeffy's refusal, word for word.
    expect(readZeffyProblem("strange")).toEqual({ problem: "refused", detail: "strange" });
  });
});

describe("zeffyErrorMessage", () => {
  it.each([
    [null, "It's waiting to be written to Zeffy."],
    ["not_connected", "The website isn't connected to Zeffy yet."],
    ["no_member", "The member's account is gone."],
    ["no_rate", "The level mapping has no Zeffy rate for the Artist level."],
    [
      "several_rates",
      "The level mapping has more than one Zeffy rate for the Artist level, so the website can't tell which to record.",
    ],
    ["no_campaign", "Zeffy has no membership form with the id in the level mapping."],
    [
      "not_verified",
      "Zeffy takes payments from the website only once the Society finishes Zeffy's verification.",
    ],
    [
      "refused: HTTP 422 missing_required_answers",
      "Zeffy refused it (HTTP 422 missing_required_answers).",
    ],
    ["busy", "Zeffy was busy."],
    ["unreachable", "Zeffy couldn't be reached."],
    [
      "unconfirmed",
      "Zeffy didn't confirm it. The website looks for it in Zeffy before it tries again.",
    ],
    ["writing", "Another try is adding it to Zeffy right now."],
    [
      "conflict",
      "Zeffy has it, but the website has two records of it. Please tell the website's technical contact.",
    ],
    [
      "hand_recorded",
      "A payment recorded in Zeffy by hand for this member is on the Payment review list, and it may be this one. Process it again there first: if it's this one, the website marks this one as in Zeffy.",
    ],
  ])("explains %s to staff", (stored, message) => {
    expect(zeffyErrorMessage(stored, "artist")).toBe(message);
  });

  it("names no level when the payment has none", () => {
    expect(zeffyErrorMessage("no_rate", null)).toBe(
      "The level mapping has no Zeffy rate for its level.",
    );
  });
});

describe("recordedMessage and zeffyOutcomeMessage", () => {
  const recorded = recordedMessage({
    kind: "check",
    level: "sponsor",
    amountCents: 50000,
    memberName: "Curtis Bell",
    paidAt: new Date("2026-11-27T18:00:00Z"),
    expiresAt: "2028-01-15T18:00:00+00:00",
  });

  it("say what was recorded and until when the membership runs", () => {
    expect(recorded).toBe(
      "Recorded: a check of $500.00 (Sponsor) from Curtis Bell, paid Friday, November 27, 2026. " +
        "Their membership now runs until Saturday, January 15, 2028.",
    );
    expect(
      recordedMessage({
        kind: "cash",
        level: "individual",
        amountCents: 3000,
        memberName: "jo@example.com",
        paidAt: new Date("2026-11-30T15:00:00Z"),
        expiresAt: "2027-11-30T15:00:00+00:00",
      }),
    ).toMatch(/^Recorded: a cash payment of \$30\.00 \(Individual\) from jo@example\.com, /);
  });

  it("then whether Zeffy has it", () => {
    expect(zeffyOutcomeMessage({ status: "written" }, "sponsor")).toBe(
      "It's in Zeffy too, and Zeffy emails the member its confirmation.",
    );
    expect(
      zeffyOutcomeMessage({ status: "waiting", problem: "not_verified", detail: null }, "sponsor"),
    ).toBe(
      "It isn't in Zeffy yet: Zeffy takes payments from the website only once the Society " +
        "finishes Zeffy's verification. The website tries again every night.",
    );
    expect(zeffyOutcomeMessage({ status: "conflict" }, "sponsor")).toContain("two records of it");
  });
});
