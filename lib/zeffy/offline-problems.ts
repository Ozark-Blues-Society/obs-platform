// Why a check or cash payment from the members screen (backlog A-1) isn't in Zeffy yet, as
// payments.zeffy_error stores it: a code, then ": " and Zeffy's own error code when there is one.
// No imports, so the members screen's form can use it without the Zeffy client or zod.

export type OfflineKind = "check" | "cash";

/** Why a check or cash payment isn't in Zeffy (yet): payments.zeffy_error before any ": detail". */
export type ZeffyWriteProblem =
  /** ZEFFY_API_KEY isn't set. */
  | "not_connected"
  /** The member's profile is gone. */
  | "no_member"
  /** No Zeffy rate is mapped to the payment's level. */
  | "no_rate"
  /** More than one is, so the website can't tell which to record. */
  | "several_rates"
  /** Zeffy has no campaign with the mapped id. */
  | "no_campaign"
  /** 403 organization_not_verified: the Society hasn't finished Zeffy's verification. */
  | "not_verified"
  /** Zeffy refused it otherwise; its error code follows. */
  | "refused"
  /** 429: too many requests just then. */
  | "busy"
  /** Zeffy couldn't be reached before anything was sent. */
  | "unreachable"
  /** A write was sent and Zeffy's answer never came, or couldn't be read: Zeffy may have it. */
  | "unconfirmed"
  /** Another try (the website's or the daily job's) is writing it to Zeffy now. Never stored. */
  | "writing"
  /** Zeffy has the payment, and the website has two records of it. */
  | "conflict"
  /**
   * A payment recorded by hand in Zeffy for the member is on the review list without having changed
   * a membership, and it may be this one: this one waits until it's processed (apply_zeffy_payment
   * then links the two), so Zeffy doesn't get it twice.
   */
  | "hand_recorded";

const PROBLEMS: readonly ZeffyWriteProblem[] = [
  "not_connected",
  "no_member",
  "no_rate",
  "several_rates",
  "no_campaign",
  "not_verified",
  "refused",
  "busy",
  "unreachable",
  "unconfirmed",
  "writing",
  "conflict",
  "hand_recorded",
];

/** payments.zeffy_error read back: the problem and Zeffy's code, if any. */
export function readZeffyProblem(
  value: string | null,
): { problem: ZeffyWriteProblem; detail: string | null } | null {
  if (!value) return null;
  const [problem, ...rest] = value.split(": ");
  const detail = rest.join(": ") || null;
  return PROBLEMS.includes(problem as ZeffyWriteProblem)
    ? { problem: problem as ZeffyWriteProblem, detail }
    : { problem: "refused", detail: value };
}
