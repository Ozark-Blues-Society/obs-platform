// A member's page on the members screen (backlog A-1): their payments, and the form that records a
// check or cash payment. The form's state and the wording staff see. Kept free of server code so
// the form and the unit tests can import it.
import { LEVEL_DUES, formatDues } from "@/lib/members/levels";
import { levelTitle } from "@/lib/members/membership";
import { dateInSocietyTimeZone, formatSocietyLongDate } from "@/lib/society-time";
import type { MembershipLevel } from "@/sanity/schemas/options";
import {
  readZeffyProblem,
  type OfflineKind,
  type ZeffyWriteProblem,
} from "@/lib/zeffy/offline-problems";
import { MEMBERS_PATH } from "./members-state";

/** A member's page: /admin/members/<profile id>. */
export function memberPath(profileId: string): string {
  return `${MEMBERS_PATH}/${encodeURIComponent(profileId)}`;
}

/** Profile and payment ids are UUIDs. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const OFFLINE_KINDS = ["check", "cash"] as const satisfies readonly OfflineKind[];

export function isOfflineKind(value: unknown): value is OfflineKind {
  return OFFLINE_KINDS.some((kind) => kind === value);
}

export const PAYMENT_KIND_LABELS: Record<"zeffy" | "check" | "cash" | "import", string> = {
  zeffy: "Zeffy",
  check: "Check",
  cash: "Cash",
  import: "Imported",
};

/** "$50.00" for 5000 cents in US dollars. */
export function formatCents(cents: number, currency = "usd"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

/** Why a check or cash payment isn't in Zeffy, as staff read it. */
export function zeffyProblemMessage(
  problem: ZeffyWriteProblem,
  detail: string | null,
  level: MembershipLevel | null,
): string {
  const levelName = level ? `the ${levelTitle(level)} level` : "its level";
  switch (problem) {
    case "not_connected":
      return "The website isn't connected to Zeffy yet.";
    case "no_member":
      return "The member's account is gone.";
    case "no_rate":
      return `The level mapping has no Zeffy rate for ${levelName}.`;
    case "several_rates":
      return `The level mapping has more than one Zeffy rate for ${levelName}, so the website can't tell which to record.`;
    case "no_campaign":
      return "Zeffy has no membership form with the id in the level mapping.";
    case "not_verified":
      return "Zeffy takes payments from the website only once the Society finishes Zeffy's verification.";
    case "refused":
      return `Zeffy refused it${detail ? ` (${detail})` : ""}.`;
    case "busy":
      return "Zeffy was busy.";
    case "unreachable":
      return "Zeffy couldn't be reached.";
    case "unconfirmed":
      return "Zeffy didn't confirm it. The website looks for it in Zeffy before it tries again.";
    case "writing":
      return "Another try is adding it to Zeffy right now.";
    case "conflict":
      return "Zeffy has it, but the website has two records of it. Please tell the website's technical contact.";
    case "hand_recorded":
      return "A payment recorded in Zeffy by hand for this member is on the Payment review list, and it may be this one. Process it again there first: if it's this one, the website marks this one as in Zeffy.";
  }
}

/** payments.zeffy_error as staff read it; a generic reason when there's none yet. */
export function zeffyErrorMessage(
  zeffyError: string | null,
  level: MembershipLevel | null,
): string {
  const read = readZeffyProblem(zeffyError);
  return read
    ? zeffyProblemMessage(read.problem, read.detail, level)
    : "It's waiting to be written to Zeffy.";
}

export type RecordPaymentField = "kind" | "level" | "paidOn";

/** What the form sent, as typed, so a refused form shows it again. */
export type RecordPaymentValues = { kind: string; level: string; paidOn: string };

/**
 * The form's state. Each answer carries the request id for the form's next send: the same one
 * after a refusal (nothing was recorded), a new one once a payment is recorded, so the next payment
 * is a new one and the same form sent twice is recorded once.
 */
export type RecordPaymentState =
  | { status: "idle" }
  | {
      status: "recorded";
      message: string;
      zeffy: "written" | "waiting" | "conflict";
      requestId: string;
    }
  | {
      status: "error";
      field: RecordPaymentField | null;
      message: string;
      values: RecordPaymentValues;
      requestId: string;
    };

/** "Individual ($30 a year)": a level as the form offers it, with the dues it's recorded at. */
export function levelWithDues(level: MembershipLevel): string {
  const dues = LEVEL_DUES.find((each) => each.level === level);
  return dues ? `${dues.title} (${formatDues(dues.pricePerYear)} a year)` : levelTitle(level);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The days a payment can be dated, on the Society's calendar (YYYY-MM-DD): from a year ago to
 * today.
 */
export function paidOnRange(now: Date): { min: string; max: string } {
  return {
    min: dateInSocietyTimeZone(new Date(now.getTime() - 365 * DAY_MS)) ?? "",
    max: dateInSocietyTimeZone(now) ?? "",
  };
}

/** The day the payment was made (YYYY-MM-DD on the Society's calendar), or what's wrong with it. */
export function readPaidOn(value: unknown, now: Date): { paidOn: string } | { problem: string } {
  const text = typeof value === "string" ? value.trim() : "";
  // A real day: 2026-02-30 doesn't come back the same.
  const valid = ISO_DATE.test(text) && dateInSocietyTimeZone(`${text}T12:00:00Z`) === text;
  if (!valid) return { problem: RECORD_MESSAGES.paidOnMissing };
  const { min, max } = paidOnRange(now);
  if (text > max) return { problem: RECORD_MESSAGES.paidOnFuture };
  if (text < min) return { problem: RECORD_MESSAGES.paidOnTooOld };
  return { paidOn: text };
}

export const RECORD_MESSAGES = {
  kindMissing: "Choose check or cash.",
  levelMissing: "Choose the membership level it pays for.",
  paidOnMissing: "Enter the day the payment was made.",
  paidOnFuture: "The day can't be in the future.",
  paidOnTooOld: "The day can't be more than a year ago.",
  notStaff: "Only administrators and membership managers can record payments.",
  noMember: "That member's account is gone.",
  alreadyRecorded: "That payment was recorded already.",
  unavailable: "The payment couldn't be recorded. Please try again in a few minutes.",
} as const;

/** "Recorded: a check of $50.00 (Artist) from Ada Lovell, paid Monday, November 30, 2026. …" */
export function recordedMessage({
  kind,
  level,
  amountCents,
  memberName,
  paidAt,
  expiresAt,
}: {
  kind: OfflineKind;
  level: MembershipLevel;
  amountCents: number;
  memberName: string;
  paidAt: Date;
  expiresAt: string;
}): string {
  const what = kind === "check" ? "a check" : "a cash payment";
  return (
    `Recorded: ${what} of ${formatCents(amountCents)} (${levelTitle(level)}) from ${memberName}, ` +
    `paid ${formatSocietyLongDate(paidAt)}. Their membership now runs until ` +
    `${formatSocietyLongDate(expiresAt)}.`
  );
}

/** What the Zeffy write came to, after "Recorded: …". */
export function zeffyOutcomeMessage(
  write:
    | { status: "written" }
    | { status: "conflict" }
    | { status: "waiting"; problem: ZeffyWriteProblem; detail: string | null },
  level: MembershipLevel,
): string {
  switch (write.status) {
    case "written":
      return "It's in Zeffy too, and Zeffy emails the member its confirmation.";
    case "conflict":
      return zeffyProblemMessage("conflict", null, level);
    case "waiting":
      return `It isn't in Zeffy yet: ${zeffyProblemMessage(write.problem, write.detail, level)} The website tries again every night.`;
  }
}
