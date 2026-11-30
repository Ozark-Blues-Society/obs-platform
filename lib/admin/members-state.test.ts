import { describe, expect, it } from "vitest";
import { societyInstant } from "@/lib/society-time";
import {
  filterMembers,
  memberFiltersQuery,
  memberName,
  memberStatus,
  memberTotals,
  membersCsv,
  membersCsvName,
  matchesSearch,
  readMemberFilters,
  withStatus,
  type ListedMember,
  type MemberRow,
} from "./members-state";

/** An instant by the Society's clocks (Central Time). */
const central = (year: number, month: number, day: number, hour = 12, minute = 0) =>
  societyInstant({ year, month, day, hour, minute });

const member = (changes: Partial<MemberRow> = {}): MemberRow => ({
  id: "00000000-0000-4000-8100-000000000001",
  firstName: "Marcus",
  lastName: "Lane",
  email: "marcus.lane@example.com",
  phone: "479-555-0101",
  level: "band",
  expiresAt: central(2027, 5, 5).toISOString(),
  autoRenew: false,
  joinedAt: central(2023, 5, 5).toISOString(),
  ...changes,
});

const NOW = central(2026, 11, 30, 10);

describe("memberStatus", () => {
  it("says never paid without an expiry, or with one that isn't a date", () => {
    expect(memberStatus(null, NOW)).toBe("none");
    expect(memberStatus("soon", NOW)).toBe("none");
  });

  it("lapses at the expiry itself: there's no grace period", () => {
    expect(memberStatus(NOW.toISOString(), NOW)).toBe("lapsed");
    expect(memberStatus(new Date(NOW.getTime() - 1).toISOString(), NOW)).toBe("lapsed");
    expect(memberStatus(new Date(NOW.getTime() + 1).toISOString(), NOW)).toBe("expiring");
  });

  it("is expiring through the 30th day on the Society's calendar, and active from the 31st", () => {
    expect(memberStatus(central(2026, 12, 30, 23, 59).toISOString(), NOW)).toBe("expiring");
    expect(memberStatus(central(2026, 12, 31, 0, 1).toISOString(), NOW)).toBe("active");
    expect(memberStatus(central(2027, 11, 30).toISOString(), NOW)).toBe("active");
  });

  it("counts calendar days in Central Time, not 24-hour periods or UTC days", () => {
    // 11:30 PM on October 20, before the clocks go back on November 1: November 20 is 31 days on,
    // although only 30 days and under two hours pass.
    const lateEvening = central(2026, 10, 20, 23, 30);
    expect(memberStatus(central(2026, 11, 20, 0, 15).toISOString(), lateEvening)).toBe("active");
    expect(memberStatus(central(2026, 11, 19, 23, 45).toISOString(), lateEvening)).toBe("expiring");
    // 9 PM on December 30 in Chicago is already December 31 in UTC.
    expect(memberStatus(central(2026, 12, 30, 21).toISOString(), central(2026, 11, 30, 12))).toBe(
      "expiring",
    );
  });
});

describe("readMemberFilters and memberFiltersQuery", () => {
  it("reads the search and the filters the screen offers", () => {
    expect(readMemberFilters({ q: "  lane ", status: "expiring", level: "band" })).toEqual({
      q: "lane",
      status: "expiring",
      level: "band",
    });
  });

  it("ignores values the screen doesn't offer, and keeps the first of repeated ones", () => {
    expect(readMemberFilters({ status: "gold", level: "family" })).toEqual({
      q: "",
      status: null,
      level: null,
    });
    expect(readMemberFilters({ q: ["a", "b"], status: ["none", "lapsed"] })).toEqual({
      q: "a",
      status: "none",
      level: null,
    });
    expect(readMemberFilters({})).toEqual({ q: "", status: null, level: null });
  });

  it("keeps at most 100 characters of a search", () => {
    expect(readMemberFilters({ q: "x".repeat(150) }).q).toHaveLength(100);
  });

  it("writes the filters back as an address query that reads the same", () => {
    const filters = { q: "José & co", status: "lapsed", level: "sponsor" } as const;
    const query = memberFiltersQuery(filters);
    expect(query).toBe("?q=Jos%C3%A9+%26+co&status=lapsed&level=sponsor");
    expect(readMemberFilters(Object.fromEntries(new URLSearchParams(query)))).toEqual(filters);
    expect(memberFiltersQuery({ q: "", status: null, level: null })).toBe("");
  });
});

describe("matchesSearch", () => {
  const jose = member({ firstName: "José", lastName: "Núñez", email: "jnunez@example.com" });

  it("finds a member by part of their name, email or phone, whatever the case", () => {
    expect(matchesSearch(member(), "MARCUS")).toBe(true);
    expect(matchesSearch(member(), "lane@")).toBe(true);
    expect(matchesSearch(member(), "555-0101")).toBe(true);
    expect(matchesSearch(member(), "casey")).toBe(false);
  });

  it("ignores accents, both ways", () => {
    expect(matchesSearch(jose, "jose nunez")).toBe(true);
    expect(matchesSearch(member({ firstName: "Jose" }), "José")).toBe(true);
  });

  it("needs every word, in any order", () => {
    expect(matchesSearch(member(), "lane marcus")).toBe(true);
    expect(matchesSearch(member(), "marcus carter")).toBe(false);
  });

  it("lets everyone through an empty search", () => {
    expect(matchesSearch(member(), "   ")).toBe(true);
  });
});

describe("filterMembers", () => {
  const members = withStatus(
    [
      member({ id: "a", level: "band" }),
      member({ id: "b", level: "individual", firstName: "Ruth", lastName: "Abbott" }),
      member({ id: "c", level: "band", expiresAt: central(2026, 6, 1).toISOString() }),
      member({ id: "d", level: null, expiresAt: null, joinedAt: null }),
    ],
    NOW,
  );
  const ids = (filters: Parameters<typeof filterMembers>[1]) =>
    filterMembers(members, filters).map((each) => each.id);

  it("filters by status, by level, by search, and by all of them together", () => {
    expect(ids({ q: "", status: null, level: null })).toEqual(["a", "b", "c", "d"]);
    expect(ids({ q: "", status: "lapsed", level: null })).toEqual(["c"]);
    expect(ids({ q: "", status: "none", level: null })).toEqual(["d"]);
    expect(ids({ q: "", status: null, level: "band" })).toEqual(["a", "c"]);
    expect(ids({ q: "ruth", status: null, level: null })).toEqual(["b"]);
    expect(ids({ q: "lane", status: "active", level: "band" })).toEqual(["a"]);
  });
});

describe("memberTotals", () => {
  const listed = (status: ListedMember["status"], level: ListedMember["level"]): ListedMember => ({
    ...member({ level }),
    status,
  });

  it("counts each level's members by status, leaving out accounts that never paid", () => {
    const totals = memberTotals([
      listed("active", "band"),
      listed("active", "band"),
      listed("expiring", "band"),
      listed("lapsed", "sponsor"),
      listed("active", "individual"),
      listed("none", null),
      listed("none", null),
    ]);
    expect(totals.levels.map(({ level }) => level)).toEqual([
      "individual",
      "band",
      "business",
      "sponsor",
    ]);
    expect(totals.levels[1].counts).toEqual({ active: 2, expiring: 1, lapsed: 0, total: 3 });
    expect(totals.levels[2].counts).toEqual({ active: 0, expiring: 0, lapsed: 0, total: 0 });
    expect(totals.all).toEqual({ active: 3, expiring: 1, lapsed: 1, total: 5 });
    expect(totals.neverPaid).toBe(2);
  });

  it("adds a row for members with a membership but no level, only when there are some", () => {
    const totals = memberTotals([listed("lapsed", null)]);
    expect(totals.levels.at(-1)).toEqual({
      level: null,
      counts: { active: 0, expiring: 0, lapsed: 1, total: 1 },
    });
    expect(totals.neverPaid).toBe(0);
  });
});

describe("membersCsv", () => {
  const BOM = String.fromCharCode(0xfeff);
  const lines = (csv: string) => csv.slice(BOM.length).split("\r\n");

  it("starts with a byte order mark and a header, and ends every line with CRLF", () => {
    const csv = membersCsv([]);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(lines(csv)).toEqual([
      '"First name","Last name","Email","Phone","Level","Status","Expires","Auto-renew","Joined"',
      "",
    ]);
  });

  it("writes one row per member, with dates on the Society's calendar", () => {
    const [, row, end] = lines(
      membersCsv(
        withStatus(
          [
            member({
              // 9 PM on March 14 in Chicago, already March 15 in UTC.
              expiresAt: central(2027, 3, 14, 21).toISOString(),
              autoRenew: true,
              joinedAt: central(2019, 3, 14, 21).toISOString(),
            }),
          ],
          NOW,
        ),
      ),
    );
    expect(row).toBe(
      '"Marcus","Lane","marcus.lane@example.com","479-555-0101","Band","Active","2027-03-14","Yes","2019-03-14"',
    );
    expect(end).toBe("");
  });

  it("leaves a never-paid account's membership cells empty", () => {
    const [, row] = lines(
      membersCsv(
        withStatus(
          [member({ phone: null, level: null, expiresAt: null, autoRenew: false, joinedAt: null })],
          NOW,
        ),
      ),
    );
    expect(row).toBe('"Marcus","Lane","marcus.lane@example.com","","","Never paid","","",""');
  });

  it("quotes commas, quotes and line breaks, so a cell stays one cell", () => {
    const [, row] = lines(
      membersCsv(
        withStatus([member({ firstName: 'Ann "Annie", Jr.', lastName: "Line\nTwo" })], NOW),
      ),
    );
    expect(row.startsWith('"Ann ""Annie"", Jr.","Line\nTwo",')).toBe(true);
  });

  it("keeps a cell that a spreadsheet would run as a formula as text", () => {
    const [, ...rows] = lines(
      membersCsv(
        withStatus(
          [
            member({ firstName: '=HYPERLINK("http://x.example","Click")', lastName: "@SUM(A1)" }),
            member({ firstName: "+1+1", lastName: "-2", phone: "\t=1" }),
          ],
          NOW,
        ),
      ),
    );
    expect(rows[0].startsWith('"\'=HYPERLINK(""http://x.example"",""Click"")","\'@SUM(A1)",')).toBe(
      true,
    );
    expect(rows[1].startsWith('"\'+1+1","\'-2","marcus.lane@example.com","\'\t=1",')).toBe(true);
  });

  it("names the file by the Society's date", () => {
    expect(membersCsvName(central(2026, 11, 30, 23, 30))).toBe("obs-members-2026-11-30.csv");
  });
});

describe("memberName", () => {
  it("is the first and last name, or the email without them", () => {
    expect(memberName(member())).toBe("Marcus Lane");
    expect(memberName(member({ lastName: null }))).toBe("Marcus");
    expect(memberName(member({ firstName: null, lastName: null }))).toBe("marcus.lane@example.com");
  });
});
