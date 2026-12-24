// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv.mts";
import { otherMapping, SAMPLE_TEXT, sampleMapping } from "./fixtures/sample.mts";
import type { Mapping } from "./mapping.mts";
import { planImport } from "./plan.mts";
import {
  canNameMemberTypes,
  canShowMemberNumbers,
  formatReport,
  type ReportInput,
} from "./report.mts";

const NOW = new Date("2026-12-11T18:00:00Z");

/** The columns that say who someone is or how to reach them. */
const PERSONAL = [
  "last_name",
  "first_name",
  "login_name",
  "work_company",
  "address1",
  "address2",
  "phone",
  "cell_phone",
  "primary_email",
];

/** What the sample's rows have in those columns. */
function personalValues(): string[] {
  const { header, rows } = parseCsv(SAMPLE_TEXT);
  const columns = header.flatMap((name, i) => (PERSONAL.includes(name) ? [i] : []));
  return rows.flatMap(({ cells }) => columns.map((i) => cells[i])).filter(Boolean);
}

/** The report on an export, before anything is written unless `change` says so. */
function reportOn(
  csv: string,
  mapping: Mapping = otherMapping(),
  change: Partial<ReportInput> = {},
): string {
  const table = parseCsv(csv);
  return formatReport({
    plan: planImport(table, mapping, NOW),
    rowCount: table.rows.length,
    file: "export.csv",
    mapping: "mapping.json",
    write: false,
    ...change,
  });
}

const sampleReport = (change: Partial<ReportInput> = {}) =>
  reportOn(SAMPLE_TEXT, sampleMapping(), change);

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
    const values = personalValues();
    expect(values.length).toBeGreaterThan(100);
    for (const value of values) expect(report, value).not.toContain(value);
    expect(report).not.toMatch(/@/);
    expect(report).not.toMatch(/555/);
  });

  it("names no member when the mapping names the wrong column", () => {
    const mapping = sampleMapping();
    const values = personalValues();
    const report = (columns: Partial<Mapping["columns"]>) =>
      reportOn(SAMPLE_TEXT, { ...mapping, columns: { ...mapping.columns, ...columns } });

    // Addresses where the dates should be: each shows by its shape only.
    const dates = report({ expiresOn: "primary_email", joinedOn: "last_name" });
    for (const value of values) expect(dates, value).not.toContain(value);
    expect(dates).toContain(
      "  Row 2 (member 10001): the expiration date isn't a date in the mapping's format: it's written like \"aaaaaaa.aaaaa@aaaaaaa.aaa\"",
    );
    // A join date is read only on a row that can be imported, so swap it alone.
    const joined = report({ joinedOn: "last_name" });
    for (const value of values) expect(joined, value).not.toContain(value);
    expect(joined).toContain(
      "  Row 2 (member 10001): the join date isn't a date in the mapping's format (it's written like \"aaaaa\"): joined on the day this membership year started",
    );
    // A date written another way still shows how: 2027-10-31 in an MM/DD/YYYY export.
    expect(report({})).toContain(
      "  Row 12 (member 10011): the expiration date isn't a date in the mapping's format: it's written like \"9999-99-99\"",
    );

    // Names, addresses or phones where the member types should be: counted, not listed, even when
    // two rows share the column's only value (address2).
    for (const memberType of PERSONAL) {
      const types = report({ memberType });
      for (const value of values) expect(types, `${memberType}: ${value}`).not.toContain(value);
      expect(types).toContain("not listed: they may be members' details.");
    }
    expect(report({ memberType: "last_name" })).toContain(
      "  Row 2 (member 10001), active: the member type isn't in the mapping",
    );

    // Names, addresses or phones where the member numbers should be: rows go by number alone, even
    // when every value looks like a member number (address2 again: "Apt 7").
    for (const memberNumber of PERSONAL) {
      const numbers = report({ memberNumber });
      for (const value of values) expect(numbers, `${memberNumber}: ${value}`).not.toContain(value);
      expect(numbers).toContain(
        "  Member numbers not shown: the column doesn't look like member numbers (digits, maybe after a few letters, on most rows).",
      );
      expect(numbers).not.toContain("(member ");
    }
    expect(report({ memberNumber: "primary_email" })).toContain(
      "  Row 9, active: the email address isn't a valid one",
    );
    expect(report({ memberNumber: "last_name" })).toContain("  Row 13: merged into row 14, ");
    expect(report({})).not.toContain("Member numbers not shown");

    // Where the household's Primary or Secondary should be: nothing in that cell shows.
    for (const household of PERSONAL) {
      const households = report({ household });
      for (const value of values) expect(households, `${household}: ${value}`).not.toContain(value);
    }
  });

  it("shows no member number when only a merged or a skipped row's doesn't look like one", () => {
    for (const number of ["10012", "10007"]) {
      expect(SAMPLE_TEXT).toContain(`\n${number},`);
      const report = reportOn(SAMPLE_TEXT.replace(`\n${number},`, "\nMarsh,"), sampleMapping());
      expect(report, number).not.toContain("Marsh");
      expect(report, number).toContain("  Member numbers not shown: ");
    }
  });

  it("names member types a member type column holds, each on its rows", () => {
    // Only when other rows show that it's the member type column.
    const ten = [..."abcdefghij"].map((letter) => `Type ${letter}`);
    for (const types of [["Lifetime"], ["Lifetime", "Corporate"], ten]) {
      expect(canNameMemberTypes(types, true)).toBe(true);
      expect(canNameMemberTypes(types, false)).toBe(false);
    }
    expect(canNameMemberTypes(["x@example.com"], true)).toBe(false);
    expect(canNameMemberTypes(["479-555-0141"], true)).toBe(false);
    expect(canNameMemberTypes([...ten, "Type k"], true)).toBe(false);

    // Any other row's type in the mapping shows it, whether or not it has a level yet.
    for (const level of ["band", null] as const) {
      const report = reportOn(
        "Email,Member Type,Expiration Date\na@example.com,Band,1/1/2027\nb@example.com,Lifetime,1/1/2027\n",
        otherMapping((config) => (config.levels = { Band: level })),
      );
      expect(report).toContain('  Member types not in the mapping: "Lifetime" (1 row)');
    }
  });

  it("shows member numbers only when most rows have one and every one looks like one", () => {
    expect(canShowMemberNumbers(["10001", "A1", "OBS-1234", "A 7", "123456789", null])).toBe(true);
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
    expect(canShowMemberNumbers(["Apt 7", "7", null])).toBe(true);
    expect(canShowMemberNumbers(["Apt 7", "7", null, null])).toBe(false);
    // No column for them: nothing to say.
    expect(canShowMemberNumbers([null, null])).toBe(true);

    // One of two rows has one, whether or not the results name it again.
    const report = reportOn(
      "Email,Member Type,Expiration Date,Member Number\na@example.com,Band,1/1/2027,Apt 7\n,Band,1/1/2027,\n",
      otherMapping(),
      { results: [{ row: 2, memberNumber: "Apt 7", outcome: "failed", error: "boom" }] },
    );
    expect(report).toContain("\n  Row 2: failed: boom\n");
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
    expect(report).toContain("File: export.csv (22 rows after the header)");
    expect(report).toContain(
      "  Not imported (the mapping doesn't use them): login_name, work_company, address1, address2, city, state, zip, country, membership_status_description",
    );
    expect(report).not.toContain("Not in the file");
    expect(report).toContain(
      "  22 rows: 11 can be imported, 2 merged into another row (the same email address), 8 can't, 1 left out (ended more than 5 years ago)",
    );
    expect(report).toContain("  By level: Individual 5, Band 2, Business 2, Sponsor 2");
    expect(report).toContain("  By status today: active 9, expiring 1, lapsed 1");
    // Whether the membership is current says which rows to fix first.
    expect(report).toContain(
      "  Row 8 (member 10007), active: no email address, which members sign in with",
    );
    expect(report).toContain(
      "  Row 23 (member 10021), lapsed: no email address, which members sign in with",
    );
    expect(report).toContain(
      '  Row 10 (member 10009), active: member type "Lifetime" isn\'t in the mapping',
    );
    expect(report).toContain("  Row 11 (member 10010): no expiration date");
    expect(report).toContain(
      "  Row 22 (member 9010), lapsed: the same email address as row 11, which has no expiration date to compare: fix that first",
    );
    expect(report).toContain('  Member types not in the mapping: "Lifetime" (1 row)');
    expect(report).toContain(
      "  Row 4 (member 10003): phone left out: no phone column holds a full number with its area code",
    );
    expect(report).toContain(
      "  Row 19 (member 10017): a secondary household member: gets an account of their own",
    );
    expect(report).toContain("  1 of these is a secondary household member. The website has no ");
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

  it("lists the rows merged into another, saying why that one and whether the names differ", () => {
    const names =
      "\n  Where the names differ, it may be another person, such as a household member: they get no account until they have an email address of their own.\n";
    expect(sampleReport()).toContain(
      "\nMerged: rows with the same email address make one member (one address, one sign-in)\n" +
        "  Row 13 (member 10012): merged into row 14 (member 10013), the primary household member's, which ends the same day; the names differ\n" +
        `  Row 21 (member 9015): merged into row 17 (member 10015), which ends later${names}`,
    );

    const report = reportOn(
      "Email,Member Type,Expiration Date\nx@example.com,Band,1/1/2027\nx@example.com,Band,1/1/2027\n",
    );
    expect(report).toContain(
      "  Row 3: merged into row 2, which ends the same day and comes first\n",
    );
    expect(report).not.toContain("names differ");
    expect(report).not.toContain("can't be imported");
  });

  it("says when the row another was merged into can't be imported, so neither is", () => {
    // A current member, whose newer row's type has no level: left out on purpose, or not yet given.
    const report = reportOn(
      "Email,Member Type,Expiration Date,First Name\nx@example.com,Band,3/1/2027,Ann\nx@example.com,Gift,6/1/2027,Bo\ny@example.com,Band,1/1/2026,\ny@example.com,Band,1/1/2027,\n",
      otherMapping((config) => (config.levels.Gift = null)),
    );
    expect(report).toContain(
      "\n  Row 2: merged into row 3, which ends later but can't be imported; the names differ\n" +
        "  Row 4: merged into row 5, which ends later\n" +
        "  Where that row can't be imported, nobody with the address is, even if this one is current: ",
    );
  });

  it("counts the member types with no level by type, not a line for each of their rows", () => {
    const report = reportOn(
      "Email,Member Type,Expiration Date\na@example.com,FAMILY,1/1/2027\nb@example.com,Family,1/1/2027\nc@example.com,Student,1/1/2027\n",
      otherMapping((config) => (config.levels = { Family: null, Student: null })),
    );
    expect(report).toContain("  3 rows: 0 can be imported, 0 merged into another row");
    expect(report).toContain(
      '\n  Member types with no level in the mapping yet: "Family" (2 rows), "Student" (1 row)\n',
    );
    expect(report).not.toMatch(/\n {2}Row \d/);
  });

  it("says whose memberships ClubExpress renews by itself, when the export does", () => {
    const report = reportOn(
      "Email,Member Type,Expiration Date,Auto Renew\na@example.com,Band,1/1/2027,Yes\nb@example.com,Band,1/1/2027,Y\nc@example.com,Band,1/1/2027,No\n",
    );
    expect(report).toContain("ClubExpress renews 2 of these memberships by itself.");
    expect(report).toContain(
      '  Not in the file: "Work Phone" (phone). Members are imported without it.',
    );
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

    const dated = (...expires: string[]) =>
      reportOn(
        `Email,Member Type,Expiration Date\n${expires.map((date, i) => `m${i}@example.com,Band,${date}`).join("\n")}\n`,
      );
    const several = dated("2/1/2025", "3/1/2022", "1/1/2020", "1/1/2024", "1/1/2015", "1/1/2027");
    expect(several).toContain(
      "  6 rows: 4 can be imported, 0 merged into another row (the same email address), 0 can't, 2 left out (ended more than 5 years ago)",
    );
    expect(several).toContain("(decision 0033)\n  Rows 4, 6\n");
    expect(several).toContain("have to be deleted by March 1, 2027, unless they renew");

    // Nobody lapsed, nobody left out: only the count says so.
    const current = dated("1/1/2027");
    expect(current).toContain("  1 row: 1 can be imported, 0 merged into another row ");
    expect(current).not.toContain("Merged:");
    expect(current).not.toContain("Left out:");
    expect(current).not.toContain("have to be deleted");
  });

  it("says when only the file was read, and when the mapping doesn't match the file", () => {
    expect(sampleReport()).toContain(
      "  Not checked: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY isn't set, so only the file was read.",
    );
    expect(sampleReport({ write: true, results: [] })).toMatch(/^ClubExpress import: WRITING/);

    const report = reportOn("Email,Member Type,Member Type\nx@example.com,Band,Band\n");
    expect(report).toContain(
      '  STOPPED: the file has no column "Expiration Date" (expiration date), which every member needs. Name the right column in the mapping.',
    );
    expect(report).toContain('  STOPPED: the file has more than one column called "Member Type".');
    expect(report).toMatch(/Nothing can be imported until the mapping matches the file.\n$/);
    expect(report).not.toContain("Rows");
  });
});
