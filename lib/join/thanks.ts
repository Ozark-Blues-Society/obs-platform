// The thank-you page after paying (backlog M-4, /join/thanks) checks the member's own profile every
// few seconds for about a minute, until the payment webhook (M-5) records the payment. Plain rules
// with no server code, so the page, its status route and the tests share them.
import { membershipStanding } from "@/lib/members/membership";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { isMembershipLevel } from "@/lib/members/access";

/** How often the page asks for the member's status. */
export const POLL_INTERVAL_MS = 3_000;
/** How long it keeps asking before it says the confirmation will come by email. */
export const POLL_TIMEOUT_MS = 60_000;

/** What the status route answers for the signed-in member: their own membership, nothing else. */
export type MembershipStatus = { level: MembershipLevel | null; expiresAt: string | null };

/** A recorded payment, as the page shows it. */
export type ConfirmedMembership = { level: MembershipLevel; expiresAt: string };

/**
 * The membership a payment has been recorded for since the page opened, or null if none has: the
 * membership is active now, and its level or end date has changed. M-5 sets both from each payment
 * (a renewal moves the end date a year on), so a member who renews while still active counts too.
 */
export function recordedMembership(
  before: MembershipStatus,
  now: MembershipStatus,
  at: Date,
): ConfirmedMembership | null {
  const standing = membershipStanding({ ...now, autoRenew: false }, at);
  if (standing.kind !== "active") return null;
  const previousEnd = before.expiresAt === null ? Number.NaN : Date.parse(before.expiresAt);
  const endsLater = !Number.isFinite(previousEnd) || Date.parse(standing.expiresAt) > previousEnd;
  return endsLater || standing.level !== before.level
    ? { level: standing.level, expiresAt: standing.expiresAt }
    : null;
}

/** The status route's answer, checked: null if it isn't one. */
export function parseMembershipStatus(value: unknown): MembershipStatus | null {
  if (value === null || typeof value !== "object") return null;
  const { level, expiresAt } = value as Record<string, unknown>;
  if (level !== null && !isMembershipLevel(level)) return null;
  if (expiresAt !== null && typeof expiresAt !== "string") return null;
  return { level, expiresAt };
}

// The membership when the member opened the Join page, kept in the tab's sessionStorage. Zeffy
// brings them back to /join/thanks only after they've paid, and the webhook may have recorded the
// payment by then, so the page compares with this instead of with what it finds when it opens.
// Zeffy's form opens in the same tab, and sessionStorage outlasts the visit to Zeffy.

/** The sessionStorage key. */
export const BASELINE_KEY = "obs-join-membership-before";
/** How long the saved membership is used: paying takes minutes, not hours. */
export const BASELINE_MAX_AGE_MS = 3 * 60 * 60 * 1000;

type Baseline = MembershipStatus & { memberId: string; savedAt: number };

/** Saves `status`, `memberId`'s membership as the Join page found it. */
export function saveBaseline(
  storage: Pick<Storage, "setItem">,
  memberId: string,
  status: MembershipStatus,
  now: Date,
): void {
  const baseline: Baseline = { memberId, ...status, savedAt: now.getTime() };
  try {
    storage.setItem(BASELINE_KEY, JSON.stringify(baseline));
  } catch {
    // Storage is off or full: the page compares with what it finds when it opens.
  }
}

/**
 * The membership saved for `memberId` within the last few hours, or null: none, someone else's (a
 * shared computer), too old, or unreadable.
 */
export function readBaseline(
  storage: Pick<Storage, "getItem">,
  memberId: string,
  now: Date,
): MembershipStatus | null {
  let saved: unknown;
  try {
    saved = JSON.parse(storage.getItem(BASELINE_KEY) ?? "null");
  } catch {
    return null;
  }
  if (saved === null || typeof saved !== "object") return null;
  const { memberId: savedFor, savedAt } = saved as Record<string, unknown>;
  const age = typeof savedAt === "number" ? now.getTime() - savedAt : Number.NaN;
  if (savedFor !== memberId || !(age >= 0 && age <= BASELINE_MAX_AGE_MS)) return null;
  return parseMembershipStatus(saved);
}

/** Forgets the saved membership, once the payment has been confirmed. */
export function clearBaseline(storage: Pick<Storage, "removeItem">): void {
  try {
    storage.removeItem(BASELINE_KEY);
  } catch {
    // Nothing to forget.
  }
}

const NO_STORAGE = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

/** The tab's sessionStorage, or a stand-in that keeps nothing where the browser refuses it. */
export function tabStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  try {
    return window.sessionStorage;
  } catch {
    return NO_STORAGE;
  }
}
