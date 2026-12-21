// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPhoneNumber, PHONE_MAX_LENGTH } from "../../lib/account/profile-state.ts";
import { DEFAULT_MAPPING } from "./cli.mts";
import { parseCsv } from "./csv.mts";
import { parseMapping, type Mapping } from "./mapping.mts";
import {
  endOfDay,
  parseDate,
  planImport,
  RECORD_YEARS,
  recordLimit,
  statusAt,
  yearStart,
  type PlannedMember,
} from "./plan.mts";

// Noon on December 11, 2026, Central Time.
const NOW = new Date("2026-12-11T18:00:00Z");
const SAMPLE = new URL("./fixtures/clubexpress-sample.csv", import.meta.url);

const mapping = (change?: (config: Mapping) => void): Mapping => {
  const config = parseMapping(readFileSync(DEFAULT_MAPPING, "utf8"));
  change?.(config);
  return config;
};
const sample = () => planImport(parseCsv(readFileSync(SAMPLE, "utf8")), mapping(), NOW);
const plan = (csv: string, config = mapping()) => planImport(parseCsv(csv), config, NOW);
const HEADER =
  "Email,Member Type,Expiration Date,First Name,Last Name,Date Joined,Auto Renew,Cell Phone,Home Phone";

const iso = (date: Date) => date.toISOString();

describe("planImport on the sample export", () => {
  it("imports the rows it can and says why it skips the others", () => {
    const result = sample();
    expect(result.blocked).toBe(false);
    expect(result.members.map((m) => [m.row, m.memberNumber, m.email, m.level, m.status])).toEqual([
      [2, "10001", "lucinda.marsh@example.com", "individual", "active"],
      [3, "10002", "theo.banks@example.com", "band", "active"],
      [4, "10003", "marisol.ortega@example.com", "business", "expiring"],
      [5, "10004", "gus.whitaker@example.com", "sponsor", "active"],
      [6, "10005", "ines.calloway@example.com", "individual", "lapsed"],
      [7, "10006", "wendell.pricehale@example.com", "band", "active"],
      [15, "10014", "j.okafor@example.com", "business", "active"],
      [17, "10015", "fern.tolliver@example.com", "individual", "active"],
      [18, "10016", "basil.rourke@example.com", "sponsor", "active"],
      [19, "10017", "della.mayhew@example.com", "individual", "active"],
    ]);
    expect(result.skipped).toEqual([
      { row: 8, memberNumber: "10007", skip: { code: "no_email" } },
      { row: 9, memberNumber: "10008", skip: { code: "bad_email" } },
      {
        row: 10,
        memberNumber: "10009",
        skip: { code: "unmapped_member_type", memberType: "Lifetime" },
      },
      { row: 11, memberNumber: "10010", skip: { code: "no_expiry" } },
      { row: 12, memberNumber: "10011", skip: { code: "bad_expiry", value: "2027-10-31" } },
      { row: 13, memberNumber: "10012", skip: { code: "same_email", rows: [14] } },
      { row: 14, memberNumber: "10013", skip: { code: "same_email", rows: [13] } },
    ]);
    // Orrin Vance's membership ended in 2019.
    expect(result.leftOut).toEqual([20]);
  });

  it("keeps names and phones My Account accepts, and warns about what it changed", () => {
    const byRow = new Map(sample().members.map((m) => [m.row, m]));
    const facts = (row: number) => {
      const m = byRow.get(row) as PlannedMember;
      return [m.firstName, m.lastName, m.phone, m.warnings.map((w) => w.code)];
    };
    expect(facts(2)).toEqual(["Lucinda", "Marsh", "(479) 555-0141", []]);
    // The cell phone comes first in the mapping.
    expect(facts(3)).toEqual(["Theo", "Banks", "479-555-0142", ["auto_renew"]]);
    // Seven digits: no area code.
    expect(facts(4)).toEqual(["Marisol", "Ortega", null, ["phone_left_out"]]);
    expect(facts(5)).toEqual(["Gus", "Whitaker", "(479) 555-0144 x12", []]);
    expect(facts(7)).toEqual(['Wendell "Dell"', "Price-Hale", "+1 479 555 0146", ["no_join_date"]]);
    expect(facts(15)).toEqual([null, "Okafor", null, ["no_first_name"]]);
    expect(facts(17)).toEqual(["Fern", "Tolliver", null, ["auto_renew"]]);
    // Two numbers in one cell aren't a phone number.
    expect(facts(18)).toEqual(["Basil", "Rourke", null, ["phone_left_out", "expires_far_ahead"]]);
    expect(facts(19)).toEqual(["Della", "Mayhew", null, ["join_date_later"]]);
  });

  it("dates each membership on the Society's calendar", () => {
    const byRow = new Map(sample().members.map((m) => [m.row, m]));
    const dates = (row: number) => {
      const m = byRow.get(row) as PlannedMember;
      return [iso(m.expiresAt), iso(m.paidAt), iso(m.joinedAt)];
    };
    // Expires at the end of March 31 (daylight time); the year began April 1, 2026; joined at noon.
    expect(dates(2)).toEqual([
      "2027-04-01T04:59:59.999Z",
      "2026-04-01T17:00:00.000Z",
      "2019-03-14T17:00:00.000Z",
    ]);
    // Standard time.
    expect(dates(4)).toEqual([
      "2026-12-21T05:59:59.999Z",
      "2025-12-21T18:00:00.000Z",
      "2020-01-05T18:00:00.000Z",
    ]);
    // No join date: joined the day the year began.
    expect(dates(7)).toEqual([
      "2027-08-16T04:59:59.999Z",
      "2026-08-16T17:00:00.000Z",
      "2026-08-16T17:00:00.000Z",
    ]);
    // A year that starts after today is paid today.
    expect(dates(18)).toEqual(["2029-04-01T04:59:59.999Z", iso(NOW), "2025-03-03T18:00:00.000Z"]);
    // A join date after today isn't kept.
    expect(dates(19)).toEqual([
      "2027-02-01T05:59:59.999Z",
      "2026-02-01T18:00:00.000Z",
      "2026-02-01T18:00:00.000Z",
    ]);
  });
});

describe("planImport", () => {
  it("stops when a column every member needs is missing, or named twice", () => {
    const missing = plan("Email,Member Type\nx@example.com,Band\n");
    expect(missing.blocked).toBe(true);
    expect(missing.columns.missing.map((m) => m.field)).toContain("expiresOn");
    expect(missing.members).toEqual([]);
    const twice = plan(
      "Email,Member Type,Expiration Date,Email\nx@example.com,Band,1/1/2027,y@example.com\n",
    );
    expect(twice.blocked).toBe(true);
    expect(twice.columns.duplicated).toEqual(["Email"]);
  });

  it("matches member types and yes values whatever their case", () => {
    const result = plan(
      `${HEADER}\na@example.com, BUSINESS ,1/31/2027,A,,,yes\nb@example.com,band,1/31/2027,B,,,TRUE\nc@example.com,Band,1/31/2027,C,,,No\nd@example.com,Band,1/31/2027,D,,,0\n`,
    );
    expect(result.members.map((m) => [m.level, m.warnings.map((w) => w.code)])).toEqual([
      ["business", ["no_join_date", "auto_renew"]],
      ["band", ["no_join_date", "auto_renew"]],
      ["band", ["no_join_date"]],
      ["band", ["no_join_date"]],
    ]);
    const custom = plan(
      `${HEADER}\na@example.com,Band,1/31/2027,A,,1/1/2026,X\nb@example.com,Band,1/31/2027,B,,1/1/2026,Yes\n`,
      mapping((config) => (config.yes = ["x"])),
    );
    expect(custom.members.map((m) => m.warnings.map((w) => w.code))).toEqual([["auto_renew"], []]);
  });

  it("cuts a name to 100 characters, as the database counts them, with one warning", () => {
    const long = "🎸".repeat(101);
    const [member] = plan(
      `${HEADER}\na@example.com,Band,1/31/2027,${long},${long},1/1/2026\n`,
    ).members;
    expect([...(member.firstName ?? "")]).toHaveLength(100);
    expect([...(member.lastName ?? "")]).toHaveLength(100);
    expect(member.warnings).toEqual([{ code: "name_cut" }]);
  });

  it("reads a short row's missing cells as blank, and tidies spacing", () => {
    const [member] = plan(`${HEADER}\n  A@Example.COM ,Band,1/31/2027,  Ann   Lee \n`).members;
    expect([member.email, member.firstName, member.lastName, member.phone]).toEqual([
      "a@example.com",
      "Ann Lee",
      null,
      null,
    ]);
  });

  it("dates joining from the payment when the export has no join date column", () => {
    const [member] = plan(
      "Email,Member Type,Expiration Date\na@example.com,Band,1/31/2027\n",
    ).members;
    expect(member.joinedAt).toEqual(member.paidAt);
    expect(member.warnings).toEqual([]);
  });

  it("warns about a join date it can't read, and keeps the year's start instead", () => {
    const [member] = plan(`${HEADER}\na@example.com,Band,1/31/2027,A,,Jan 2020\n`).members;
    expect(member.warnings).toEqual([{ code: "bad_join_date", value: "Jan 2020" }]);
    expect(member.joinedAt).toEqual(member.paidAt);
  });

  it("keeps the year's start for a join date after the expiration date, though before today", () => {
    const [member] = plan(`${HEADER}\na@example.com,Band,6/30/2026,A,,8/1/2026\n`).members;
    expect(member.warnings).toEqual([{ code: "join_date_later" }]);
    expect(member.joinedAt).toEqual(member.paidAt);
  });

  it("dates joining no later than now: joined today, before noon, is now", () => {
    const morning = new Date("2026-12-11T15:00:00Z"); // 9 a.m. Central Time
    const [member] = planImport(
      parseCsv(`${HEADER}\na@example.com,Band,6/30/2027,A,,12/11/2026\n`),
      mapping(),
      morning,
    ).members;
    expect(member.warnings).toEqual([]);
    expect(iso(member.paidAt)).toBe("2026-07-01T17:00:00.000Z");
    expect(member.joinedAt).toEqual(morning);
  });

  it("leaves out a phone longer than the database takes, though the form's check passes it", () => {
    const long = `479-555-0141${".".repeat(30)}`;
    expect([...long].length).toBeGreaterThan(PHONE_MAX_LENGTH);
    expect(isPhoneNumber(long)).toBe(true);
    const [member] = plan(
      `${HEADER}\na@example.com,Band,1/31/2027,A,,1/1/2026,,${long},(479) 555-0161\n`,
    ).members;
    expect(member.phone).toBe("(479) 555-0161");
    expect(member.warnings).toEqual([]);
  });
});

describe("the Society's 5-year record limit (decision 0033)", () => {
  const at = (now: string, ...expires: string[]) =>
    planImport(
      parseCsv(
        `${HEADER}\n${expires.map((date, i) => `m${i}@example.com,Band,${date},M,,1/1/2010`).join("\n")}\n`,
      ),
      mapping(),
      new Date(now),
    );
  const imported = (result: ReturnType<typeof at>) => result.members.map((m) => m.row);

  it("leaves out a membership that ended more than 5 years ago, and no other", () => {
    const result = at(
      "2026-12-11T18:00:00Z",
      "12/10/2021", // 5 years and a day
      "12/11/2021", // 5 years today
      "12/12/2021",
      "12/11/2020",
      "12/11/2027",
    );
    expect(result.leftOut).toEqual([2, 5]);
    expect(imported(result)).toEqual([3, 4, 6]);
    expect(result.skipped).toEqual([]);
    // Someone inside the limit keeps their join date, however long ago it was.
    expect(result.members.map((m) => iso(m.joinedAt).slice(0, 10))).toEqual(
      Array(3).fill("2010-01-01"),
    );
  });

  it("counts the days on the Society's calendar, not UTC's", () => {
    // 9 p.m. on December 11 in Arkansas is December 12 in UTC.
    expect(at("2026-12-12T03:00:00Z", "12/11/2021").leftOut).toEqual([]);
    expect(at("2026-12-12T06:00:00Z", "12/11/2021").leftOut).toEqual([2]);
  });

  it("dates the limit 5 years after the last day, February 29 as February 28", () => {
    expect(recordLimit({ year: 2024, month: 5, day: 31 })).toBe("2029-05-31");
    expect(recordLimit({ year: 2024, month: 2, day: 29 })).toBe("2029-02-28");
    // Only February 29 moves, however many leap years are in between.
    expect(recordLimit({ year: 2024, month: 2, day: 10 })).toBe("2029-02-10");
    expect(recordLimit({ year: 2024, month: 5, day: 29 })).toBe("2029-05-29");
    expect(at("2029-02-28T18:00:00Z", "2/29/2024").leftOut).toEqual([]);
    expect(at("2029-03-01T18:00:00Z", "2/29/2024").leftOut).toEqual([2]);
    expect(at("2026-12-11T18:00:00Z", "5/31/2024").members[0].recordLimit).toBe("2029-05-31");
  });

  it("is the limit the website's daily job deletes former members' records by", () => {
    const migration = readFileSync(
      new URL(
        "../../supabase/migrations/20261221233000_delete_former_members.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const years = /p\.expires_at at time zone '[^']+'\) \+ interval '(\d+) years'/.exec(migration);

    expect(Number(years?.[1])).toBe(RECORD_YEARS);
  });

  it("leaves the row out whatever else is wrong with it, and its address doesn't count as shared", () => {
    const result = plan(
      `${HEADER}\n,Band,1/31/2015\nx@example.com,Student,1/31/2015\na@example.com,Band,1/31/2015\nA@example.com,Band,1/31/2027,A,,1/1/2026\n`,
    );
    expect(result.leftOut).toEqual([2, 3, 4]);
    expect(result.skipped).toEqual([]);
    expect(imported(result)).toEqual([5]);
  });
});

describe("parseDate", () => {
  it("reads each format, with or without a time of day after the date", () => {
    expect(parseDate("12/31/2026", "MM/DD/YYYY")).toEqual({ year: 2026, month: 12, day: 31 });
    expect(parseDate("1/5/2027 12:00:00 AM", "MM/DD/YYYY")).toEqual({
      year: 2027,
      month: 1,
      day: 5,
    });
    expect(parseDate("31/12/2026", "DD/MM/YYYY")).toEqual({ year: 2026, month: 12, day: 31 });
    expect(parseDate("2026-12-31", "YYYY-MM-DD")).toEqual({ year: 2026, month: 12, day: 31 });
    expect(parseDate("2026-12-31T00:00:00", "YYYY-MM-DD")).toEqual({
      year: 2026,
      month: 12,
      day: 31,
    });
    expect(parseDate("2028-02-29", "YYYY-MM-DD")).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it("refuses what isn't a real date in the format", () => {
    for (const text of [
      "02/30/2027",
      "13/01/2027",
      "12/31/26",
      "Dec 31, 2026",
      "",
      "12/31/2026 soon",
    ]) {
      expect(parseDate(text, "MM/DD/YYYY"), text).toBeNull();
    }
    expect(parseDate("2027-02-29", "YYYY-MM-DD")).toBeNull();
    expect(parseDate("12/31/2026", "DD/MM/YYYY")).toBeNull();
    expect(parseDate("2026-12-31", "MM/DD/YYYY")).toBeNull();
  });
});

describe("the membership's dates", () => {
  it("ends at the last moment of the day, on the days the clocks change too", () => {
    expect(iso(endOfDay({ year: 2027, month: 3, day: 14 }))).toBe("2027-03-15T04:59:59.999Z");
    expect(iso(endOfDay({ year: 2026, month: 11, day: 1 }))).toBe("2026-11-02T05:59:59.999Z");
  });

  it("starts the year the day after the same date a year before", () => {
    expect(iso(yearStart({ year: 2026, month: 12, day: 31 }))).toBe("2026-01-01T18:00:00.000Z");
    expect(iso(yearStart({ year: 2028, month: 2, day: 29 }))).toBe("2027-03-01T18:00:00.000Z");
    expect(iso(yearStart({ year: 2027, month: 2, day: 28 }))).toBe("2026-03-01T18:00:00.000Z");
  });

  it("has the daily job's status: expiring within 30 days on the calendar, lapsed once ended", () => {
    const ends = (day: number, month = 1, year = 2027) => endOfDay({ year, month, day });
    expect(statusAt(ends(10), NOW)).toBe("expiring"); // 30 days
    expect(statusAt(ends(11), NOW)).toBe("active"); // 31 days
    expect(statusAt(endOfDay({ year: 2026, month: 12, day: 11 }), NOW)).toBe("expiring");
    expect(statusAt(endOfDay({ year: 2026, month: 12, day: 10 }), NOW)).toBe("lapsed");
    expect(statusAt(NOW, NOW)).toBe("lapsed");
  });
});
