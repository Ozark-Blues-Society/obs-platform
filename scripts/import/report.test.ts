// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_MAPPING } from "./cli.mts";
import { parseCsv } from "./csv.mts";
import { parseMapping, type Mapping } from "./mapping.mts";
import { planImport } from "./plan.mts";
import {
  canNameMemberTypes,
  canShowMemberNumbers,
  formatReport,
  type ReportInput,
} from "./report.mts";

const NOW = new Date("2026-12-11T18:00:00Z");
const SAMPLE_TEXT = readFileSync(
  new URL("./fixtures/clubexpress-sample.csv", import.meta.url),
  "utf8",
);

function sampleReport(change: Partial<ReportInput> = {}): string {
  const table = parseCsv(SAMPLE_TEXT);
  const plan = planImport(table, parseMapping(readFileSync(DEFAULT_MAPPING, "utf8")), NOW);
  return formatReport({
    plan,
    rowCount: table.rows.length,
    file: "export.csv",
    mapping: "mapping.json",
    write: false,
    ...change,
  });
}

describe("formatReport", () => {
  it("names no member: no name, address or phone from the export appears", () => {
    const report = sampleReport({
      results: [
        { row: 2, memberNumber: "10001", outcome: "new_account" },
        { row: 3, memberNumber: "10002", outcome: "has_membership" },
        {
          row: 4,
          memberNumber: "10003",
          outcome: "failed",
          error: "Recording the membership failed: 57014 timeout",
        },
      ],
    });
    const table = parseCsv(SAMPLE_TEXT);
    const personal = new Set([
      "First Name",
      "Last Name",
      "Email",
      "Home Phone",
      "Cell Phone",
      "Address 1",
      "Notes",
    ]);
    const columns = table.header.flatMap((name, i) => (personal.has(name) ? [i] : []));
    const values = table.rows.flatMap(({ cells }) => columns.map((i) => cells[i])).filter(Boolean);
    expect(values.length).toBeGreaterThan(60);
    for (const value of values) expect(report, value).not.toContain(value);
    expect(report).not.toMatch(/@/);
    expect(report).not.toMatch(/555/);
  });

  it("names no member when the mapping names the wrong column", () => {
    const table = parseCsv(SAMPLE_TEXT);
    const mapping = parseMapping(readFileSync(DEFAULT_MAPPING, "utf8"));
    const report = (columns: Partial<Mapping["columns"]>) =>
      formatReport({
        plan: planImport(table, { ...mapping, columns: { ...mapping.columns, ...columns } }, NOW),
        rowCount: table.rows.length,
        file: "export.csv",
        mapping: "mapping.json",
        write: false,
      });
    const personal = ["First Name", "Last Name", "Email", "Home Phone", "Cell Phone", "Address 1"];
    const columns = table.header.flatMap((name, i) => (personal.includes(name) ? [i] : []));
    const values = table.rows.flatMap(({ cells }) => columns.map((i) => cells[i])).filter(Boolean);

    // Addresses where the dates should be: each shows by its shape only.
    const dates = report({ expiresOn: "Email", joinedOn: "Last Name" });
    for (const value of values) expect(dates, value).not.toContain(value);
    expect(dates).toContain(
      "  Row 2 (member 10001): the expiration date isn't a date in the mapping's format: it's written like \"aaaaaaa.aaaaa@aaaaaaa.aaa\"",
    );
    // A join date is read only on a row that can be imported, so swap it alone.
    const joined = report({ joinedOn: "Last Name" });
    for (const value of values) expect(joined, value).not.toContain(value);
    expect(joined).toContain(
      "  Row 2 (member 10001): the join date isn't a date in the mapping's format (it's written like \"aaaaa\"): joined on the day this membership year started",
    );
    // A date written another way still shows how: 2027-10-31 in an MM/DD/YYYY export.
    expect(report({})).toContain(
      "  Row 12 (member 10011): the expiration date isn't a date in the mapping's format: it's written like \"9999-99-99\"",
    );

    // Names or phones where the member types should be: counted, not listed.
    for (const memberType of ["Last Name", "Home Phone", "Email"]) {
      const types = report({ memberType });
      for (const value of values) expect(types, `${memberType}: ${value}`).not.toContain(value);
      expect(types).toContain("they look like members' details, not member types.");
    }
    expect(report({ memberType: "Last Name" })).toContain(
      "  Row 2 (member 10001): the member type isn't in the mapping",
    );

    // Names, addresses or phones where the member numbers should be: rows go by number alone.
    for (const memberNumber of personal) {
      const numbers = report({ memberNumber });
      for (const value of values) expect(numbers, `${memberNumber}: ${value}`).not.toContain(value);
      expect(numbers).toContain(
        "  Member numbers not shown: they don't all look like member numbers (digits, maybe after a few letters).",
      );
      expect(numbers).not.toContain("(member ");
    }
    expect(report({ memberNumber: "Email" })).toContain(
      "  Row 9: the email address isn't a valid one",
    );
    expect(report({})).not.toContain("Member numbers not shown");
  });

  it("names member types a member type column holds, each on its rows", () => {
    expect(canNameMemberTypes(new Map([["Lifetime", 1]]))).toBe(true);
    expect(
      canNameMemberTypes(
        new Map([
          ["Family", 30],
          ["Student", 4],
        ]),
      ),
    ).toBe(true);
    expect(
      canNameMemberTypes(
        new Map([
          ["Marsh", 1],
          ["Banks", 1],
        ]),
      ),
    ).toBe(false);
    expect(canNameMemberTypes(new Map([["x@example.com", 1]]))).toBe(false);
    expect(canNameMemberTypes(new Map([["479-555-0141", 1]]))).toBe(false);
    const many = new Map(Array.from({ length: 11 }, (_, i) => [`Type ${"abcdefghijk"[i]}`, 30]));
    expect(canNameMemberTypes(many)).toBe(false);
  });

  it("shows member numbers only when every one looks like a member number", () => {
    expect(canShowMemberNumbers(["10001", "OBS-1234", "A 7", "123456789", null])).toBe(true);
    for (const value of [
      "Marsh",
      "lucinda.marsh@example.com",
      "(479) 555-0141",
      "479-555-0142",
      "4795550141",
      "101 Sample Rd",
    ]) {
      expect(canShowMemberNumbers(["10001", value]), value).toBe(false);
    }
  });

  it("lists the columns it reads and leaves out, and what it would do with each row", () => {
    const report = sampleReport({
      results: [
        { row: 2, memberNumber: "10001", outcome: "new_account" },
        { row: 3, memberNumber: "10002", outcome: "already_imported", otherExpiry: true },
        { row: 4, memberNumber: "10003", outcome: "has_membership" },
        { row: 5, memberNumber: "10004", outcome: "shared_email" },
        { row: 6, memberNumber: null, outcome: "failed", error: "Making the account failed: boom" },
      ],
    });
    expect(report).toContain("ClubExpress import: DRY RUN, nothing was written");
    expect(report).toContain("File: export.csv (18 rows after the header)");
    expect(report).toContain(
      "  Not imported (the mapping doesn't use them): Address 1, City, State, Zip, Status, Notes",
    );
    expect(report).toContain(
      '  Not in the file: "Work Phone" (phone). Members are imported without it.',
    );
    expect(report).toContain(
      "  18 rows: 10 can be imported, 7 can't, 1 left out (ended more than 5 years ago)",
    );
    expect(report).toContain("  By level: Individual 4, Band 2, Business 2, Sponsor 2");
    expect(report).toContain("  By status today: active 8, expiring 1, lapsed 1");
    expect(report).toContain(
      '  Row 10 (member 10009): member type "Lifetime" isn\'t in the mapping',
    );
    expect(report).toContain('  Member types not in the mapping: "Lifetime" (1 row)');
    expect(report).toContain(
      "  Row 4 (member 10003): phone left out: no phone column holds a full number with its area code",
    );
    expect(report).toContain("ClubExpress renews 2 of these memberships by itself.");
    expect(report).toContain("On the website (read only: --write would do this)");
    expect(report).toContain(
      "  1 new accounts, 0 memberships added to accounts members already had, 1 already imported, 1 not changed: already members on the website, 1 not changed: two accounts have the address, 1 failed",
    );
    expect(report).toContain(
      "  Row 3 (member 10002): imported before with another expiration date: not changed.",
    );
    expect(report).toContain(
      "  Row 4 (member 10003): already a member on the website: not changed. Compare the two memberships by hand.",
    );
    expect(report).toContain(
      "  Row 5 (member 10004): two accounts have this address: not changed.",
    );
    expect(report).toContain("  Row 6: failed: Making the account failed: boom");
  });

  it("lists the rows left out by the 5-year limit, and when the first lapsed member reaches it", () => {
    const report = sampleReport();
    expect(report).toContain(
      "\nLeft out: the membership ended more than 5 years ago (decision 0033)\n  Row 20\n",
    );
    // Row 6's membership ended on May 31, 2024, the only lapsed one.
    expect(report).toContain(
      "  The first lapsed member's records have to be deleted by May 31, 2029, unless they renew: 5 years after the membership ended (decision 0033)",
    );

    const dated = (...expires: string[]) => {
      const table = parseCsv(
        `Email,Member Type,Expiration Date\n${expires.map((date, i) => `m${i}@example.com,Band,${date}`).join("\n")}\n`,
      );
      return formatReport({
        plan: planImport(table, parseMapping(readFileSync(DEFAULT_MAPPING, "utf8")), NOW),
        rowCount: table.rows.length,
        file: "export.csv",
        mapping: "mapping.json",
        write: false,
      });
    };
    const several = dated("2/1/2025", "3/1/2022", "1/1/2020", "1/1/2024", "1/1/2015", "1/1/2027");
    expect(several).toContain(
      "  6 rows: 4 can be imported, 0 can't, 2 left out (ended more than 5 years ago)",
    );
    expect(several).toContain("(decision 0033)\n  Rows 4, 6\n");
    expect(several).toContain("have to be deleted by March 1, 2027, unless they renew");

    // Nobody lapsed, nobody left out: only the count says so.
    const current = dated("1/1/2027");
    expect(current).toContain(
      "  1 row: 1 can be imported, 0 can't, 0 left out (ended more than 5 years ago)",
    );
    expect(current).not.toContain("Left out:");
    expect(current).not.toContain("have to be deleted");
  });

  it("says when only the file was read, and when the mapping doesn't match the file", () => {
    expect(sampleReport()).toContain(
      "  Not checked: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY isn't set, so only the file was read.",
    );
    expect(sampleReport({ write: true, results: [] })).toMatch(/^ClubExpress import: WRITING/);

    const table = parseCsv("Email,Member Type,Member Type\nx@example.com,Band,Band\n");
    const report = formatReport({
      plan: planImport(table, parseMapping(readFileSync(DEFAULT_MAPPING, "utf8")), NOW),
      rowCount: 1,
      file: "export.csv",
      mapping: "mapping.json",
      write: false,
    });
    expect(report).toContain(
      '  STOPPED: the file has no column "Expiration Date" (expiration date), which every member needs. Name the right column in the mapping.',
    );
    expect(report).toContain('  STOPPED: the file has more than one column called "Member Type".');
    expect(report).toMatch(/Nothing can be imported until the mapping matches the file.\n$/);
    expect(report).not.toContain("Rows");
  });
});
