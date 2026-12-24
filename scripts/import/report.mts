/**
 * The import's report, as text for the terminal. It names rows by their number in the export (and
 * the ClubExpress member number), never by a member's name, address or phone: the report can then
 * be read, kept or passed on without carrying anyone's details.
 */
import { formatCalendarDate } from "../../lib/society-time.ts";
import { MEMBERSHIP_LEVELS, optionTitle } from "../../sanity/schemas/options.ts";
import { FIELDS } from "./mapping.mts";
import {
  RECORD_YEARS,
  type ImportPlan,
  type MembershipStatus,
  type MergeReason,
  type Skip,
  type Warning,
} from "./plan.mts";
import type { MemberResult, Outcome } from "./run.mts";

/**
 * What a cell the import couldn't read looks like, never what it says: letters as "a", digits as
 * "9" ("99.99.9999"), enough to see a date written another way. A mapping that names the wrong
 * column can put a member's address or name in that cell, and the report names no one.
 */
export function shape(value: string): string {
  const masked = [...value.replace(/\p{L}/gu, "a").replace(/\p{N}/gu, "9")];
  return masked.length > 30 ? `${masked.slice(0, 30).join("")}...` : masked.join("");
}

/**
 * Whether the member types that aren't in the mapping can be named: only when other rows' types are
 * in it (`othersMapped`), which shows that this is the member type column. A mapping that names the
 * wrong column (names, addresses, phones) gives values it doesn't have: then the report counts them
 * and names none. How many rows have a value doesn't tell: a household's members share an address.
 */
export function canNameMemberTypes(types: readonly string[], othersMapped: boolean): boolean {
  return othersMapped && types.length <= 10 && types.every((type) => !/@|\d{4}/.test(type));
}

/**
 * Whether rows can be named by member number: only when most have one and every one looks like a
 * member number, digits after at most a few letters ("10001", "OBS-1234"). A mapping that names the
 * wrong column would put a member's name, address or phone beside the row instead ("Apt 7", on the
 * few rows with an address2): then rows go by their number in the export alone.
 */
export function canShowMemberNumbers(numbers: readonly (string | null)[]): boolean {
  const given = numbers.filter((number) => number !== null);
  if (given.length === 0) return true; // None to show, as without a member number column.
  return (
    given.length * 2 > numbers.length &&
    given.every((number) => /^[A-Za-z]{0,4}[- ]?\d{1,9}$/.test(number))
  );
}

export function describeSkip(
  skip: Exclude<Skip, { code: "no_level" }>,
  nameMemberType = true,
): string {
  switch (skip.code) {
    case "no_email":
      return "no email address, which members sign in with";
    case "bad_email":
      return "the email address isn't a valid one";
    case "same_email_undated":
      return `the same email address as row ${skip.rows.join(", ")}, which has no expiration date to compare: fix that first`;
    case "no_member_type":
      return "no member type";
    case "unmapped_member_type":
      return nameMemberType
        ? `member type "${skip.memberType}" isn't in the mapping`
        : "the member type isn't in the mapping";
    case "no_expiry":
      return "no expiration date";
    case "bad_expiry":
      return `the expiration date isn't a date in the mapping's format: it's written like "${shape(skip.value)}"`;
  }
}

export function describeWarning(warning: Warning): string {
  switch (warning.code) {
    case "phone_left_out":
      return "phone left out: no phone column holds a full number with its area code";
    case "no_first_name":
      return "no first name";
    case "name_cut":
      return "a name longer than 100 characters was cut";
    case "no_join_date":
      return "no join date: joined on the day this membership year started";
    case "bad_join_date":
      return `the join date isn't a date in the mapping's format (it's written like "${shape(warning.value)}"): joined on the day this membership year started`;
    case "join_date_later":
      return "the join date is after the expiration date or today: joined on the day this membership year started";
    case "auto_renew":
      return "ClubExpress renews this membership by itself: imported with automatic renewal off";
    case "expires_far_ahead":
      return "the membership ends more than two years from now: check the expiration date";
    case "secondary":
      return "a secondary household member: gets an account of their own";
  }
}

const MERGE_REASONS: Record<MergeReason, string> = {
  ends_later: "which ends later",
  primary: "the primary household member's, which ends the same day",
  first: "which ends the same day and comes first",
};

const OUTCOMES: Record<Outcome, string> = {
  new_account: "new accounts",
  existing_account: "memberships added to accounts members already had",
  already_imported: "already imported",
  has_membership: "not changed: already members on the website",
  shared_email: "not changed: two accounts have the address",
  failed: "failed",
};

const countBy = <T,>(items: readonly T[], key: (item: T) => string) => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface ReportInput {
  plan: ImportPlan;
  /** Rows the file has, blank ones aside. */
  rowCount: number;
  file: string;
  mapping: string;
  write: boolean;
  /** What each member got (or would get, on a dry run); undefined when the database wasn't read. */
  results?: readonly MemberResult[];
}

export function formatReport({
  plan,
  rowCount,
  file,
  mapping,
  write,
  results,
}: ReportInput): string {
  const lines: string[] = [];
  const section = (title: string) => lines.push("", title);
  // Each row once: the results name the imported rows again.
  const showNumbers = canShowMemberNumbers(
    [...plan.members, ...plan.skipped, ...plan.merged].map((each) => each.memberNumber),
  );
  const number = ({ row, memberNumber }: { row: number; memberNumber: string | null }) =>
    memberNumber && showNumbers ? `${row} (member ${memberNumber})` : `${row}`;
  const rowName = (each: { row: number; memberNumber: string | null }) => `Row ${number(each)}`;

  lines.push(
    write
      ? "ClubExpress import: WRITING to the website's database"
      : "ClubExpress import: DRY RUN, nothing was written",
    `File: ${file} (${plural(rowCount, "row")} after the header)`,
    `Mapping: ${mapping}`,
  );

  const { columns } = plan;
  section("Columns");
  lines.push(
    `  Read: ${columns.read.join(", ") || "none"}`,
    `  Not imported (the mapping doesn't use them): ${columns.unmapped.join(", ") || "none"}`,
  );
  for (const { field, column } of columns.missing) {
    const label = FIELDS[field].label;
    lines.push(
      FIELDS[field].required
        ? `  STOPPED: the file has no column "${column}" (${label}), which every member needs. Name the right column in the mapping.`
        : `  Not in the file: "${column}" (${label}). Members are imported without it.`,
    );
  }
  for (const column of columns.duplicated) {
    lines.push(`  STOPPED: the file has more than one column called "${column}".`);
  }
  if (!showNumbers) {
    lines.push(
      "  Member numbers not shown: the column doesn't look like member numbers (digits, maybe after a few letters, on most rows). Check that the mapping's memberNumber names the right column.",
    );
  }
  if (plan.blocked) {
    lines.push("", "Nothing can be imported until the mapping matches the file.");
    return `${lines.join("\n")}\n`;
  }

  const { members, skipped, merged, leftOut } = plan;
  section("Rows");
  lines.push(
    `  ${plural(rowCount, "row")}: ${members.length} can be imported, ${merged.length} merged into another row (the same email address), ${skipped.length} can't, ${leftOut.length} left out (ended more than ${RECORD_YEARS} years ago)`,
  );
  const levels = countBy(members, (member) => member.level);
  lines.push(
    `  By level: ${MEMBERSHIP_LEVELS.map(
      ({ value }) => `${optionTitle(MEMBERSHIP_LEVELS, value)} ${levels.get(value) ?? 0}`,
    ).join(", ")}`,
  );
  const statuses = countBy(members, (member) => member.status);
  const order: MembershipStatus[] = ["active", "expiring", "lapsed"];
  lines.push(`  By status today: ${order.map((s) => `${s} ${statuses.get(s) ?? 0}`).join(", ")}`);
  const [firstLimit] = members
    .filter((member) => member.status === "lapsed")
    .map((member) => member.recordLimit)
    .sort();
  if (firstLimit) {
    lines.push(
      `  The first lapsed member's records have to be deleted by ${formatCalendarDate(firstLimit)}, unless they renew: ${RECORD_YEARS} years after the membership ended (decision 0033)`,
    );
  }

  if (skipped.length > 0) {
    section("Not imported (fix the row in the export, or the mapping, and run again)");
    const unmapped = countBy(
      skipped.flatMap(({ skip }) => (skip.code === "unmapped_member_type" ? [skip] : [])),
      (skip) => skip.memberType,
    );
    const othersMapped = members.length > 0 || skipped.some(({ skip }) => skip.code === "no_level");
    const named = canNameMemberTypes([...unmapped.keys()], othersMapped);
    const noLevel = new Map<string, number>();
    for (const { skip, status, ...each } of skipped) {
      if (skip.code === "no_level") {
        // Only the mapping needs fixing, so by member type, not a line for each of its rows.
        noLevel.set(skip.memberType, (noLevel.get(skip.memberType) ?? 0) + 1);
        continue;
      }
      const now = status ? `, ${status}` : "";
      lines.push(`  ${rowName(each)}${now}: ${describeSkip(skip, named)}`);
    }
    if (noLevel.size > 0) {
      lines.push(
        `  Member types with no level in the mapping yet: ${[...noLevel]
          .map(([memberType, n]) => `"${memberType}" (${plural(n, "row")})`)
          .join(", ")}`,
      );
    }
    if (unmapped.size > 0 && named) {
      lines.push(
        `  Member types not in the mapping: ${[...unmapped]
          .map(([memberType, n]) => `"${memberType}" (${plural(n, "row")})`)
          .join(", ")}`,
      );
    } else if (unmapped.size > 0) {
      const rows = [...unmapped.values()].reduce((sum, n) => sum + n, 0);
      lines.push(
        `  Member types not in the mapping: ${plural(unmapped.size, "different value")} on ${plural(rows, "row")}, not listed: they may be members' details. Check that the mapping's memberType names the right column.`,
      );
    }
  }

  if (merged.length > 0) {
    section("Merged: rows with the same email address make one member (one address, one sign-in)");
    const notImported = new Set(skipped.map((each) => each.row));
    for (const each of merged) {
      const stopped = notImported.has(each.into.row) ? " but can't be imported" : "";
      const name = each.otherName ? "; the names differ" : "";
      lines.push(
        `  ${rowName(each)}: merged into row ${number(each.into)}, ${MERGE_REASONS[each.reason]}${stopped}${name}`,
      );
    }
    if (merged.some((each) => notImported.has(each.into.row))) {
      lines.push(
        "  Where that row can't be imported, nobody with the address is, even if this one is current: fix that row, or give its member type a level.",
      );
    }
    if (merged.some((each) => each.otherName)) {
      lines.push(
        "  Where the names differ, it may be another person, such as a household member: they get no account until they have an email address of their own.",
      );
    }
  }

  if (leftOut.length > 0) {
    section(`Left out: the membership ended more than ${RECORD_YEARS} years ago (decision 0033)`);
    lines.push(`  ${leftOut.length === 1 ? "Row" : "Rows"} ${leftOut.join(", ")}`);
  }

  const warned = members.filter((member) => member.warnings.length > 0);
  if (warned.length > 0) {
    section("Imported with a change");
    for (const member of warned) {
      for (const warning of member.warnings) {
        lines.push(`  ${rowName(member)}: ${describeWarning(warning)}`);
      }
    }
    const autoRenew = members.filter((member) =>
      member.warnings.some((warning) => warning.code === "auto_renew"),
    );
    if (autoRenew.length > 0) {
      lines.push(
        `  ClubExpress renews ${plural(autoRenew.length, "of these memberships", "of these memberships")} by itself. On the website they renew on Zeffy, so decide how these members hear that.`,
      );
    }
    const secondary = members.filter((member) =>
      member.warnings.some((warning) => warning.code === "secondary"),
    );
    if (secondary.length > 0) {
      lines.push(
        `  ${plural(secondary.length, "of these is a secondary household member", "of these are secondary household members")}. The website has no family memberships: once the household's ends, each of them renews their own, so decide how they hear that.`,
      );
    }
  }

  section(write ? "Written" : "On the website (read only: --write would do this)");
  if (!results) {
    lines.push(
      "  Not checked: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY isn't set, so only the file was read.",
    );
    return `${lines.join("\n")}\n`;
  }
  const outcomes = countBy(results, (result) => result.outcome);
  lines.push(
    `  ${(Object.keys(OUTCOMES) as Outcome[])
      .map((outcome) => `${outcomes.get(outcome) ?? 0} ${OUTCOMES[outcome]}`)
      .join(", ")}`,
  );
  for (const result of results) {
    if (result.outcome === "has_membership") {
      lines.push(
        `  ${rowName(result)}: already a member on the website: not changed. Compare the two memberships by hand.`,
      );
    } else if (result.outcome === "shared_email") {
      lines.push(`  ${rowName(result)}: two accounts have this address: not changed.`);
    } else if (result.otherExpiry) {
      lines.push(
        `  ${rowName(result)}: imported before with another expiration date: not changed.`,
      );
    } else if (result.outcome === "failed") {
      lines.push(`  ${rowName(result)}: failed: ${result.error ?? "unknown error"}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
