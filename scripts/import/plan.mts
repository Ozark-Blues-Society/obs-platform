/**
 * Turns the rows of a ClubExpress export into the members to import, before anything is written.
 * Every row is checked; a row that can't be imported is kept with the reason, rows with the same
 * email address become one member, a row past the Society's record limit is left out, and a row
 * imported with a change (a phone number left out, say) carries a warning, all for the dry-run
 * report.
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
  | { code: "no_expiry" }
  | { code: "bad_expiry"; value: string }
  /** These rows have the same address and no date to read: which row ends last isn't known. */
  | { code: "same_email_undated"; rows: number[] }
  | { code: "no_member_type" }
  | { code: "unmapped_member_type"; memberType: string }
  /** The mapping has the member type, by this name, but no level for it yet. */
  | { code: "no_level"; memberType: string };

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
  | { code: "expires_far_ahead" }
  /** A secondary member of a ClubExpress household, imported with an account of their own. */
  | { code: "secondary" };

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
  /** The status the membership has now, or null when its expiration date can't be read. */
  status: MembershipStatus | null;
  skip: Skip;
}

/** A row merged into another with the same email address: one address signs in one person. */
export interface MergedRow {
  row: number;
  memberNumber: string | null;
  /** The row that stands for both: nothing is imported from this one. */
  into: { row: number; memberNumber: string | null };
  /** Why that one. */
  reason: MergeReason;
  /** The two rows have different names: maybe two people who share the address. */
  otherName: boolean;
}

/** It ends later or, on the same day, it's the primary household member's or comes first. */
export type MergeReason = "ends_later" | "primary" | "first";

export interface ImportPlan {
  columns: ResolvedColumns;
  /** A required column is missing, or named twice in the file: nothing can be imported. */
  blocked: boolean;
  members: PlannedMember[];
  skipped: SkippedRow[];
  merged: MergedRow[];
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

/** A row of the export, as the checks read it. */
interface ExportRow {
  row: number;
  memberNumber: string | null;
  cells: readonly string[];
  /** A field's cell, tidied: "" when it's blank or the file has no such column. */
  cell: (field: Exclude<Field, "phone">) => string;
  email: string;
  /** The membership's last day, or null when the cell isn't a date in the mapping's format. */
  expires: CalendarDate | null;
}
type DatedRow = ExportRow & { expires: CalendarDate };

const isDated = (each: ExportRow): each is DatedRow => each.expires !== null;

/** A household's member other than its primary one: the column says something, but not Primary. */
const isSecondary = (each: ExportRow) => !/^(primary)?$/i.test(each.cell("household"));

const fullName = (each: ExportRow) =>
  sameName(`${each.cell("firstName")} ${each.cell("lastName")}`);

/**
 * Why `a` stands for `b`, a row with the same email address, or null when it's the other way
 * round. A household's members share one expiration date: between them, the primary's row counts.
 */
function mergeReason(a: DatedRow, b: DatedRow): MergeReason | null {
  const [ends, otherEnds] = [isoDate(a.expires), isoDate(b.expires)];
  if (ends !== otherEnds) return ends > otherEnds ? "ends_later" : null;
  if (isSecondary(a) !== isSecondary(b)) return isSecondary(b) ? "primary" : null;
  return a.row < b.row ? "first" : null;
}

/** Checks every row of the export against the mapping, as of `now`. Writes nothing. */
export function planImport(table: CsvTable, mapping: Mapping, now: Date): ImportPlan {
  const columns = resolveColumns(table.header, mapping);
  const blocked =
    columns.missing.some(({ field }) => FIELDS[field].required) || columns.duplicated.length > 0;
  const plan: ImportPlan = { columns, blocked, members: [], skipped: [], merged: [], leftOut: [] };
  if (blocked) return plan;

  const levels = new Map(
    Object.entries(mapping.levels).map(([name, level]) => [sameName(name), { name, level }]),
  );
  const yes = new Set(mapping.yes.map(sameName));
  const farAhead = now.getTime() + 2 * 365 * DAY_MS;
  const today = dateInSocietyTimeZone(now) ?? "";

  const skip = ({ row, memberNumber, expires }: ExportRow, reason: Skip) => {
    const status = expires && statusAt(endOfDay(expires), now);
    plan.skipped.push({ row, memberNumber, status, skip: reason });
  };

  const addressed: ExportRow[] = [];
  for (const { row, cells } of table.rows) {
    const cell = (field: Exclude<Field, "phone">) => {
      const index = columns.index[field];
      return index === undefined ? "" : tidy(cells[index] ?? "");
    };
    const each: ExportRow = {
      row,
      memberNumber: cell("memberNumber") || null,
      cells,
      cell,
      email: normalizeEmail(cell("email")),
      expires: parseDate(cell("expiresOn"), mapping.dateFormat),
    };
    // Checked before the rest: whatever else such a row needs, there's nothing to fix in it.
    if (each.expires && recordLimit(each.expires) < today) plan.leftOut.push(row);
    else if (!each.email) skip(each, { code: "no_email" });
    else if (!looksLikeEmail(each.email)) skip(each, { code: "bad_email" });
    else addressed.push(each);
  }

  // One address signs in one person, so rows that share one make one member, from the row that ends
  // last. That's settled before the member types are read: a newer membership whose type has no
  // level yet mustn't let an older one in, which a later run wouldn't correct.
  for (const [email, rows] of Map.groupBy(addressed, (each) => each.email)) {
    const dated = rows.filter(isDated);
    const undated = rows.filter((each) => !isDated(each));
    if (undated.length > 0) {
      for (const each of undated) {
        const value = each.cell("expiresOn");
        skip(each, value ? { code: "bad_expiry", value } : { code: "no_expiry" });
      }
      const undatedRows = undated.map((each) => each.row);
      for (const each of dated) skip(each, { code: "same_email_undated", rows: undatedRows });
      continue;
    }
    const kept = dated.reduce((best, each) => (mergeReason(best, each) ? best : each));
    const { row, memberNumber, cells, cell, expires } = kept;
    for (const each of dated) {
      const reason = mergeReason(kept, each);
      if (!reason) continue; // The kept row itself.
      plan.merged.push({
        row: each.row,
        memberNumber: each.memberNumber,
        into: { row, memberNumber },
        reason,
        otherName: fullName(each) !== fullName(kept),
      });
    }

    const memberType = cell("memberType");
    if (!memberType) {
      skip(kept, { code: "no_member_type" });
      continue;
    }
    const mapped = levels.get(sameName(memberType));
    if (!mapped) {
      skip(kept, { code: "unmapped_member_type", memberType });
      continue;
    }
    const { name: mappedType, level } = mapped;
    if (!level) {
      skip(kept, { code: "no_level", memberType: mappedType });
      continue;
    }

    const warnings: Warning[] = [];
    if (isSecondary(kept)) warnings.push({ code: "secondary" });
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

  // By address until here: back to the file's order.
  for (const rows of [plan.members, plan.skipped, plan.merged]) rows.sort((a, b) => a.row - b.row);
  return plan;
}
