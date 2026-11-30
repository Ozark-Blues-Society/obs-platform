import "server-only";
import { isMembershipLevel } from "@/lib/members/access";
import { createClient } from "@/lib/supabase/server";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { memberRow, type ProfileRow } from "./members";
import { memberName, type MemberRow } from "./members-state";

// Reads for a member's page on the members screen (app/admin/members/[id]; backlog A-1) and the
// screen's list of check and cash payments not in Zeffy yet. Not a Server Function file: anyone
// can call those, so keep this one free of "use server".
//
// Everything is read as the signed-in staff member: row level security lets administrators and
// membership managers read every profile and payment, and anyone else only their own. Call these
// only for someone who seesMemberList.

/** A payment as the member's page lists it. */
export type MemberPayment = {
  id: string;
  kind: "zeffy" | "check" | "cash" | "import";
  amountCents: number;
  currency: string;
  /** ISO 8601. */
  paidAt: string;
  level: MembershipLevel | null;
  /** The expiry it gave the membership; null when it changed none. */
  periodEnd: string | null;
  inZeffy: boolean;
  zeffyError: string | null;
  /** On the payment review list now. */
  flagged: boolean;
  /** Who recorded a check or cash payment. */
  recordedBy: string | null;
};

type PaymentRow = {
  id: string;
  kind: string;
  amount_cents: number;
  currency: string;
  paid_at: string;
  level: unknown;
  period_end: string | null;
  in_zeffy: boolean;
  zeffy_error: string | null;
  review_reason: string | null;
  reviewed_at: string | null;
  recorder: { first_name: string | null; last_name: string | null; email: string } | null;
};

const KINDS = ["zeffy", "check", "cash", "import"] as const;

function memberPayment(row: PaymentRow): MemberPayment {
  return {
    id: row.id,
    kind: KINDS.find((kind) => kind === row.kind) ?? "zeffy",
    amountCents: row.amount_cents,
    currency: row.currency,
    paidAt: row.paid_at,
    level: isMembershipLevel(row.level) ? row.level : null,
    periodEnd: row.period_end,
    inZeffy: row.in_zeffy,
    zeffyError: row.zeffy_error,
    flagged: row.review_reason !== null && row.reviewed_at === null,
    recordedBy: row.recorder
      ? memberName({
          firstName: row.recorder.first_name,
          lastName: row.recorder.last_name,
          email: row.recorder.email,
        })
      : null,
  };
}

/** The member with this profile id and their payments, newest first; null when there's none. */
export async function getMemberWithPayments(
  profileId: string,
): Promise<{ member: MemberRow; payments: MemberPayment[] } | null> {
  const supabase = await createClient();
  const [profile, payments] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, first_name, last_name, email, phone, level, expires_at, auto_renew, joined_at")
      .eq("id", profileId)
      .maybeSingle(),
    supabase
      .from("payments")
      .select(
        "id, kind, amount_cents, currency, paid_at, level, period_end, in_zeffy, zeffy_error, review_reason, reviewed_at, recorder:profiles!payments_recorded_by_fkey(first_name, last_name, email)",
      )
      .eq("profile_id", profileId)
      .order("paid_at", { ascending: false })
      .order("id", { ascending: false }),
  ]);
  if (profile.error) {
    throw new Error(
      `Reading profile ${profileId} failed: ${profile.error.code} ${profile.error.message}`,
    );
  }
  if (payments.error) {
    throw new Error(
      `Reading profile ${profileId}'s payments failed: ${payments.error.code} ${payments.error.message}`,
    );
  }
  if (!profile.data) return null;
  return {
    member: memberRow(profile.data as ProfileRow),
    // Each payment has one recorder, so PostgREST embeds an object; without generated database
    // types, supabase-js types it as a list.
    payments: ((payments.data ?? []) as unknown as PaymentRow[]).map(memberPayment),
  };
}

/** A check or cash payment that isn't in Zeffy yet (or is, with two records), for the list. */
export type WaitingPayment = {
  id: string;
  profileId: string | null;
  memberName: string | null;
  kind: "check" | "cash";
  paidAt: string;
  level: MembershipLevel | null;
  /** True for one Zeffy has, with two records on the website (zeffy_error 'conflict'). */
  inZeffy: boolean;
  zeffyError: string | null;
};

/** The check and cash payments not in Zeffy yet, and those with two records, oldest first. */
export async function listWaitingPayments(): Promise<WaitingPayment[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payments")
    .select(
      "id, profile_id, kind, paid_at, level, in_zeffy, zeffy_error, member:profiles!payments_profile_id_fkey(first_name, last_name, email)",
    )
    .in("kind", ["check", "cash"])
    .or("in_zeffy.eq.false,zeffy_error.eq.conflict")
    .order("paid_at", { ascending: true })
    .order("id", { ascending: true });
  if (error)
    throw new Error(`Reading the payments not in Zeffy failed: ${error.code} ${error.message}`);
  type Row = {
    id: string;
    profile_id: string | null;
    kind: string;
    paid_at: string;
    level: unknown;
    in_zeffy: boolean;
    zeffy_error: string | null;
    member: { first_name: string | null; last_name: string | null; email: string } | null;
  };
  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    profileId: row.profile_id,
    memberName: row.member
      ? memberName({
          firstName: row.member.first_name,
          lastName: row.member.last_name,
          email: row.member.email,
        })
      : null,
    kind: row.kind === "cash" ? "cash" : "check",
    paidAt: row.paid_at,
    level: isMembershipLevel(row.level) ? row.level : null,
    inZeffy: row.in_zeffy === true,
    zeffyError: row.zeffy_error,
  }));
}
