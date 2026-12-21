/**
 * Turns the rows of a ClubExpress export into the members to import, before anything is written.
 * Every row is checked; a row that can't be imported is kept with the reason, a row past the
 * Society's record limit is left out, and a row imported with a change (a phone number left out,
 * say) carries a warning, all for the dry-run report.
 */
import {
  isPhoneNumber,
  NAME_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  tidy,
} from "../../lib/account/profile-state.ts";
import { looksLikeEmail, normalizeEmail } from "../../lib/auth/sign-in-state.ts";
import { dateInSocietyTimeZone, isoDate, societyInstant } from "../../lib/society-time.ts";
import type { MembershipLevel } from "../../sanity/schemas/options.ts";
import type { CsvTable } from "./csv.mts";
import {
  FIELDS,
  resolveColumns,
  sameName,
  type DateFormat,
  type Field,
  type Mapping,
  type ResolvedColumns,
} from "./mapping.mts";

export type MembershipStatus = "active" | "expiring" | "lapsed";

/** Why a row isn't imported. */
export type Skip =
  | { code: "no_email" }
  | { code: "bad_email" }
  /** Another row has the same address: one address signs in one person. */
  | { code: "same_email"; rows: number[] }
  | { code: "no_member_type" }
  | { code: "unmapped_member_type"; memberType: string }
  | { code: "no_expiry" }
  | { code: "bad_expiry"; value: string };

/** Something the import changed or left out in a row it imports. */
export type Warning =
  /** No phone column held a number My Account's form would accept, so none is imported. */
  | { code: "phone_left_out" }
  | { code: "no_first_name" }
  /** A name longer than the website takes (100 characters) was cut. */
  | { code: "name_cut" }
  | { code: "no_join_date" }
  | { code: "bad_join_date"; value: string }
  /** The join date is after the expiration date or after today. */
  | { code: "join_date_later" }
  /** ClubExpress renews it automatically; it's imported with automatic renewal off. */
  | { code: "auto_renew" }
  /** The membership ends more than two years from now: worth checking. */
  | { code: "expires_far_ahead" };

export interface PlannedMember {
  row: number;
  memberNumber: string | null;
  /** Trimmed and lowercased, as Supabase Auth keeps it and the sign-in form sends it. */
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  level: MembershipLevel;
  /** The end of the membership's last day, Central Time: ClubExpress counts that day in. */
  expiresAt: Date;
  /** The import payment's date: the day that membership year started, never later than now. */
  paidAt: Date;
  /** The day they joined, or the payment's date when the export doesn't say. */
  joinedAt: Date;
  /** The status the membership has now, by the daily job's rule. */
  status: MembershipStatus;
  /** The last day the Society may keep their records if they never renew, YYYY-MM-DD. */
  recordLimit: string;
  warnings: Warning[];
}

export interface SkippedRow {
  row: number;
  memberNumber: string | null;
  skip: Skip;
}

export interface ImportPlan {
  columns: ResolvedColumns;
  /** A required column is missing, or named twice in the file: nothing can be imported. */
  blocked: boolean;
  members: PlannedMember[];
  skipped: SkippedRow[];
  /** Rows left out for good, by number: the membership ended more than 5 years ago. */
  leftOut: number[];
}

export type CalendarDate = { year: number; month: number; day: number };

// A date, maybe followed by the time of day some exports add ("12/31/2026 12:00:00 AM"), which
// is ignored: only the date counts.
const TIME = String.raw`(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?: ?[AaPp][Mm])?)?`;
const SLASHED = new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{4})${TIME}$`);
const ISO = new RegExp(String.raw`^(\d{4})-(\d{1,2})-(\d{1,2})${TIME}$`);

/** A date as the export writes it, or null if it isn't a real date in that format. */
export function parseDate(text: string, format: DateFormat): CalendarDate | null {
  const match = (format === "YYYY-MM-DD" ? ISO : SLASHED).exec(text.trim());
  if (!match) return null;
  const [a, b, c] = match.slice(1, 4).map(Number);
  const date =
    format === "MM/DD/YYYY"
      ? { year: c, month: a, day: b }
      : format === "DD/MM/YYYY"
        ? { year: c, month: b, day: a }
        : { year: a, month: b, day: c };
  const check = new Date(Date.UTC(date.year, date.month - 1, date.day));
  const real =
    check.getUTCFullYear() === date.year &&
    check.getUTCMonth() === date.month - 1 &&
    check.getUTCDate() === date.day;
  return real && date.year >= 1900 && date.year <= 2200 ? date : null;
}

/** How long the Society keeps a former member's records after their membership ends (decision 0033). */
export const RECORD_YEARS = 5;

/**
 * The last day the Society may keep the records of a membership that ended on `lastDay`, as
 * YYYY-MM-DD: the same date 5 years later (February 29 counts as February 28).
 */
export function recordLimit(lastDay: CalendarDate): string {
  const leapDay = lastDay.month === 2 && lastDay.day === 29;
  return isoDate({
    year: lastDay.year + RECORD_YEARS,
    month: lastDay.month,
    day: leapDay ? 28 : lastDay.day,
  });
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The last moment of a day on the Society's calendar (23:59:59.999 Central Time). */
export function endOfDay(date: CalendarDate): Date {
  const lastMinute = societyInstant({ ...date, hour: 23, minute: 59 });
  return new Date(lastMinute.getTime() + MINUTE_MS - 1);
}

const noon = (date: CalendarDate) => societyInstant({ ...date, hour: 12, minute: 0 });

/**
 * Noon on the first day of the membership year that ends on `expires`: the day after the same date
 * a year before (February 29 counts as February 28).
 */
export function yearStart(expires: CalendarDate): Date {
  const leapDay = expires.month === 2 && expires.day === 29;
  const dayBefore = {
    year: expires.year - 1,
    month: expires.month,
    day: leapDay ? 28 : expires.day,
  };
  return noon({ ...dayBefore, day: dayBefore.day + 1 });
}

/**
 * private.membership_status_at's rule, for the report (the database sets the real status): lapsed
 * once the expiry has passed, expiring when it's within 30 days on the Society's calendar.
 */
export function statusAt(expiresAt: Date, now: Date): MembershipStatus {
  if (expiresAt.getTime() <= now.getTime()) return "lapsed";
  const days =
    (Date.parse(dateInSocietyTimeZone(expiresAt) ?? "") -
      Date.parse(dateInSocietyTimeZone(now) ?? "")) /
    DAY_MS;
  return days <= 30 ? "expiring" : "active";
}

/** Characters as the database counts them (char_length). */
const chars = (text: string) => [...text];

const earlier = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

/** Checks every row of the export against the mapping, as of `now`. Writes nothing. */
export function planImport(table: CsvTable, mapping: Mapping, now: Date): ImportPlan {
  const columns = resolveColumns(table.header, mapping);
  const blocked =
    columns.missing.some(({ field }) => FIELDS[field].required) || columns.duplicated.length > 0;
  const plan: ImportPlan = { columns, blocked, members: [], skipped: [], leftOut: [] };
  if (blocked) return plan;

  const levels = new Map(
    Object.entries(mapping.levels).map(([memberType, level]) => [sameName(memberType), level]),
  );
  const yes = new Set(mapping.yes.map(sameName));
  const farAhead = now.getTime() + 2 * 365 * DAY_MS;
  const today = dateInSocietyTimeZone(now) ?? "";

  for (const { row, cells } of table.rows) {
    const cell = (field: Exclude<Field, "phone">) => {
      const index = columns.index[field];
      return index === undefined ? "" : tidy(cells[index] ?? "");
    };
    const memberNumber = cell("memberNumber") || null;
    const skip = (reason: Skip) => plan.skipped.push({ row, memberNumber, skip: reason });

    // Checked before the rest: whatever else such a row needs, there's nothing to fix in it.
    const expiresOn = cell("expiresOn");
    const expires = parseDate(expiresOn, mapping.dateFormat);
    if (expires && recordLimit(expires) < today) {
      plan.leftOut.push(row);
      continue;
    }

    const written = cell("email");
    if (!written) {
      skip({ code: "no_email" });
      continue;
    }
    const email = normalizeEmail(written);
    if (!looksLikeEmail(email)) {
      skip({ code: "bad_email" });
      continue;
    }

    const memberType = cell("memberType");
    if (!memberType) {
      skip({ code: "no_member_type" });
      continue;
    }
    const level = levels.get(sameName(memberType));
    if (!level) {
      skip({ code: "unmapped_member_type", memberType });
      continue;
    }

    if (!expiresOn) {
      skip({ code: "no_expiry" });
      continue;
    }
    if (!expires) {
      skip({ code: "bad_expiry", value: expiresOn });
      continue;
    }

    const warnings: Warning[] = [];
    const name = (field: "firstName" | "lastName") => {
      const value = chars(cell(field));
      if (value.length > NAME_MAX_LENGTH) warnings.push({ code: "name_cut" });
      return value.slice(0, NAME_MAX_LENGTH).join("").trim() || null;
    };
    const firstName = name("firstName");
    const lastName = name("lastName");
    // Column by column, a field the file doesn't have at all is in the report once, not per row.
    if (!firstName && columns.index.firstName !== undefined) {
      warnings.push({ code: "no_first_name" });
    }

    // The first phone column with a number My Account's form accepts.
    const phones = columns.index.phone.map((index) => tidy(cells[index] ?? "")).filter(Boolean);
    const phone =
      phones.find((each) => chars(each).length <= PHONE_MAX_LENGTH && isPhoneNumber(each)) ?? null;
    if (!phone && phones.length > 0) warnings.push({ code: "phone_left_out" });

    const expiresAt = endOfDay(expires);
    if (expiresAt.getTime() > farAhead) warnings.push({ code: "expires_far_ahead" });
    const paidAt = earlier(yearStart(expires), now);

    let joinedAt = paidAt;
    if (columns.index.joinedOn !== undefined) {
      const joinedOn = cell("joinedOn");
      const joined = joinedOn ? parseDate(joinedOn, mapping.dateFormat) : null;
      if (!joinedOn) warnings.push({ code: "no_join_date" });
      else if (!joined) warnings.push({ code: "bad_join_date", value: joinedOn });
      else if (isoDate(joined) > isoDate(expires) || isoDate(joined) > today) {
        warnings.push({ code: "join_date_later" });
      } else joinedAt = earlier(noon(joined), now);
    }

    if (columns.index.autoRenew !== undefined && yes.has(sameName(cell("autoRenew")))) {
      warnings.push({ code: "auto_renew" });
    }

    plan.members.push({
      row,
      memberNumber,
      email,
      firstName,
      lastName,
      phone,
      level,
      expiresAt,
      paidAt,
      joinedAt,
      status: statusAt(expiresAt, now),
      recordLimit: recordLimit(expires),
      // Both names cut is one warning.
      warnings: warnings.filter((each, i) => warnings.findIndex((w) => w.code === each.code) === i),
    });
  }

  // One address signs in one person, so rows that share one wait for a person to decide whose it
  // is: none of them is imported.
  const byEmail = Map.groupBy(plan.members, (member) => member.email);
  plan.members = plan.members.filter((member) => {
    const rows = byEmail.get(member.email)!.map((each) => each.row);
    if (rows.length === 1) return true;
    plan.skipped.push({
      row: member.row,
      memberNumber: member.memberNumber,
      skip: { code: "same_email", rows: rows.filter((each) => each !== member.row) },
    });
    return false;
  });
  plan.skipped.sort((a, b) => a.row - b.row);
  return plan;
}
