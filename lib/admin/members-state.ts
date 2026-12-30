// The members screen (backlog A-1): everyone with an account, with their membership, as
// administrators and membership managers see it. Plain rules with no server code, so the page
// (app/admin/members), its CSV export (app/admin/members/export) and the tests share them.
//
// - The status follows the database's rule, private.membership_status_at() in
//   supabase/migrations/20261126163935_membership_status_from_row.sql, worked out from expires_at
//   when the list is made, so it's right even before the daily job updates profiles.status: lapsed
//   once expires_at has passed (no grace period, board-decisions §4), expiring when it ends within
//   30 days on the Society's calendar (Central Time), active otherwise. An account that has never
//   paid has no expires_at: "none".
// - The search finds members by name, email or phone, ignoring case and accents; every word typed
//   has to match.
// - The totals count the whole membership, whatever the filters, by level and status.
// - The export holds the members listed, filters applied.
import { isMembershipLevel } from "@/lib/members/access";
import { EXPIRING_WITHIN_DAYS, joinedYear, levelTitle } from "@/lib/members/membership";
import { dateInSocietyTimeZone, formatSocietyDate } from "@/lib/society-time";
import { MEMBERSHIP_LEVELS, type MembershipLevel } from "@/sanity/schemas/options";

export const MEMBERS_PATH = "/admin/members";
export const MEMBERS_EXPORT_PATH = `${MEMBERS_PATH}/export`;

/** A member's profile as the screen reads it. */
export type MemberRow = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  /** profiles.level: null until the first payment. */
  level: MembershipLevel | null;
  /** profiles.expires_at, ISO 8601: null until the first payment. */
  expiresAt: string | null;
  autoRenew: boolean;
  /** profiles.joined_at, ISO 8601: null until the first payment. */
  joinedAt: string | null;
};

export const MEMBER_STATUSES = ["active", "expiring", "lapsed", "none"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const STATUS_LABELS: Record<MemberStatus, string> = {
  active: "Active",
  expiring: "Expiring soon",
  lapsed: "Lapsed",
  none: "Never paid",
};

export function isMemberStatus(value: unknown): value is MemberStatus {
  return MEMBER_STATUSES.some((status) => status === value);
}

/** A member with the status their membership has now. */
export type ListedMember = MemberRow & { status: MemberStatus };

const DAY_MS = 24 * 60 * 60 * 1000;

/** The day `instant` falls on in the Society's time zone, counted in days since 1970. */
const societyDay = (instant: Date) =>
  Date.parse(`${dateInSocietyTimeZone(instant)}T00:00:00Z`) / DAY_MS;

/** The status of a membership that ends at `expiresAt` (null: never paid), as of `now`. */
export function memberStatus(expiresAt: string | null, now: Date): MemberStatus {
  const expires = expiresAt === null ? Number.NaN : Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return "none";
  if (expires <= now.getTime()) return "lapsed";
  return societyDay(new Date(expires)) - societyDay(now) <= EXPIRING_WITHIN_DAYS
    ? "expiring"
    : "active";
}

/** Each member with their status as of `now`. */
export function withStatus(members: readonly MemberRow[], now: Date): ListedMember[] {
  return members.map((member) => ({ ...member, status: memberStatus(member.expiresAt, now) }));
}

// --- Search and filters -------------------------------------------------------------------------

/** What the list shows: the search and the filters, from the page's address. */
export type MemberFilters = {
  /** The search, trimmed; "" for none. */
  q: string;
  status: MemberStatus | null;
  level: MembershipLevel | null;
};

export const NO_FILTERS: MemberFilters = { q: "", status: null, level: null };

/** The longest search kept: more than any name or address needs. */
const SEARCH_LENGTH = 100;

type SearchParamValue = string | string[] | undefined;

const firstValue = (value: SearchParamValue) => (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * The filters in the page's address (?q=…&status=…&level=…). A value the screen doesn't offer is
 * ignored, so a made-up address shows everyone rather than an error.
 */
export function readMemberFilters(params: Record<string, SearchParamValue>): MemberFilters {
  const status = firstValue(params.status);
  const level = firstValue(params.level);
  return {
    q: firstValue(params.q).trim().slice(0, SEARCH_LENGTH),
    status: isMemberStatus(status) ? status : null,
    level: isMembershipLevel(level) ? level : null,
  };
}

/** The address query for these filters ("?q=…"), or "" for none: for links that keep them. */
export function memberFiltersQuery(filters: MemberFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status) params.set("status", filters.status);
  if (filters.level) params.set("level", filters.level);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function hasFilters(filters: MemberFilters): boolean {
  return memberFiltersQuery(filters) !== "";
}

/** Lowercase and without accents, so "jose" finds "José". */
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Whether every word of the search is in the member's name, email or phone. */
export function matchesSearch(member: MemberRow, search: string): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = fold(
    [member.firstName, member.lastName, member.email, member.phone].filter(Boolean).join(" "),
  );
  return words.every((word) => text.includes(word));
}

/** The members the filters let through, in the order given. */
export function filterMembers(
  members: readonly ListedMember[],
  filters: MemberFilters,
): ListedMember[] {
  return members.filter(
    (member) =>
      (filters.status === null || member.status === filters.status) &&
      (filters.level === null || member.level === filters.level) &&
      matchesSearch(member, filters.q),
  );
}

// --- Totals --------------------------------------------------------------------------------------

/** The statuses of someone who has had a membership: the totals' columns. */
export const MEMBERSHIP_STATUSES = ["active", "expiring", "lapsed"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export type StatusCounts = Record<MembershipStatus, number> & { total: number };

export type MemberTotals = {
  /** One row per level, cheapest first, then members with no level, if there are any. */
  levels: { level: MembershipLevel | null; counts: StatusCounts }[];
  /** Every level together. */
  all: StatusCounts;
  /** Accounts that have never paid, which the rows above leave out. */
  neverPaid: number;
};

const noCounts = (): StatusCounts => ({ active: 0, expiring: 0, lapsed: 0, total: 0 });

/** How many members each level has in each status. */
export function memberTotals(members: readonly ListedMember[]): MemberTotals {
  const byLevel = new Map<MembershipLevel | null, StatusCounts>(
    MEMBERSHIP_LEVELS.map(({ value }) => [value, noCounts()]),
  );
  const all = noCounts();
  let neverPaid = 0;
  for (const member of members) {
    if (member.status === "none") {
      neverPaid += 1;
      continue;
    }
    let counts = byLevel.get(member.level);
    if (!counts) {
      counts = noCounts();
      byLevel.set(member.level, counts);
    }
    counts[member.status] += 1;
    counts.total += 1;
    all[member.status] += 1;
    all.total += 1;
  }
  const levels = [...byLevel.entries()]
    .filter(([level, counts]) => level !== null || counts.total > 0)
    .map(([level, counts]) => ({ level, counts }));
  return { levels, all, neverPaid };
}

// --- What the screen shows -----------------------------------------------------------------------

/** "Jordan Ellis", or the email when the profile has no name. */
export function memberName(member: Pick<MemberRow, "firstName" | "lastName" | "email">): string {
  return [member.firstName, member.lastName].filter(Boolean).join(" ").trim() || member.email;
}

/** "Artist", or "" for none. */
export function memberLevel(level: MembershipLevel | null): string {
  return level === null ? "" : levelTitle(level);
}

/** "Mar 14, 2027": the day a membership ends, on the Society's calendar; "" for none. */
export function memberDate(timestamp: string | null): string {
  return timestamp === null || !Number.isFinite(Date.parse(timestamp))
    ? ""
    : formatSocietyDate(timestamp);
}

/** "2019": the year a member joined; "" for none. */
export function memberJoinedYear(joinedAt: string | null): string {
  return joinedYear(joinedAt) ?? "";
}

// --- CSV export ----------------------------------------------------------------------------------

const CSV_HEADER = [
  "First name",
  "Last name",
  "Email",
  "Phone",
  "Level",
  "Status",
  "Expires",
  "Auto-renew",
  "Joined",
];

/**
 * A spreadsheet would run a cell that starts with one of these as a formula. Members write their
 * own names and phone numbers, so a name such as =HYPERLINK(…) mustn't become a live formula in a
 * volunteer's spreadsheet (CSV injection): such a cell gets a leading apostrophe, which keeps it
 * text.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(value: string): string {
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return `"${text.replace(/"/g, '""')}"`;
}

/** "2027-03-14": a day on the Society's calendar, as spreadsheets sort it; "" for none. */
const csvDate = (timestamp: string | null) =>
  (timestamp !== null && dateInSocietyTimeZone(timestamp)) || "";

/**
 * The members as a CSV file: a header row, then one row per member, every cell quoted, lines
 * ending in CRLF (RFC 4180). It starts with a byte order mark, so Excel reads accented names as
 * UTF-8.
 */
export function membersCsv(members: readonly ListedMember[]): string {
  const rows = members.map((member) => [
    member.firstName ?? "",
    member.lastName ?? "",
    member.email,
    member.phone ?? "",
    memberLevel(member.level),
    STATUS_LABELS[member.status],
    csvDate(member.expiresAt),
    member.expiresAt === null ? "" : member.autoRenew ? "Yes" : "No",
    csvDate(member.joinedAt),
  ]);
  return `\uFEFF${[CSV_HEADER, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** The export's file name: obs-members-2026-11-30.csv, dated on the Society's calendar. */
export function membersCsvName(now: Date): string {
  return `obs-members-${dateInSocietyTimeZone(now)}.csv`;
}
