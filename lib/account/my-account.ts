import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentUser, requireUser } from "@/lib/auth/user";
import { isMembershipLevel } from "@/lib/members/access";
import { waitingPaymentCounts, type MembershipFacts } from "@/lib/members/membership";
import { ACCOUNT_PATH } from "@/lib/site/navigation";
import { readSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

/**
 * What My Account shows from the signed-in member's own profile row (backlog M-8), their latest
 * membership payment (M-6) and one that waits for staff (op-0vy.75).
 */
export type MyAccount = MembershipFacts & {
  /** The address they sign in with (profiles.email follows Supabase Auth). */
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  /** profiles.joined_at: when the membership started. Null until the first payment. */
  joinedAt: string | null;
  /**
   * Their latest membership payment was made online on Zeffy (backlog M-6): payments.kind `zeffy`,
   * and Zeffy's own type for it `online`, not one recorded by hand in Zeffy. Zeffy then keeps their
   * card and any auto-renew. False for a check, cash or imported payment, and before the first one.
   */
  paidOnline: boolean;
  /**
   * They've paid, but the payment waits on the payment review list (M-5): it changes their membership
   * only once staff apply it. The page says so instead of asking them to pay again.
   */
  paymentInReview: boolean;
};

// Everything the page shows, and nothing else: not the staff notes, which members may read but My
// Account doesn't show.
const COLUMNS = "email, first_name, last_name, phone, level, expires_at, auto_renew, joined_at";

// How the member's latest membership payment was made, and nothing else of it.
const PAYMENT_COLUMNS = "kind, zeffy_type:zeffy_details->>type";

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/**
 * When the member made their latest payment that waits on the payment review list, or null: a Zeffy
 * payment that changed no membership, with an open flag because its rate isn't in the level mapping
 * or it couldn't be matched to one member. Not one refunded, lost in a dispute or deleted in Zeffy:
 * they haven't paid then. Filtered to the member's own, because administrators and membership
 * managers may read everyone's payments.
 */
async function waitingPaymentMadeAt(
  supabase: SupabaseClient,
  userId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("payments")
    .select("paid_at")
    .eq("profile_id", userId)
    .eq("kind", "zeffy")
    .is("period_end", null)
    .in("review_reason", ["unmapped_rate", "unmatched"])
    .is("reviewed_at", null)
    .order("paid_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`Reading the member's payments failed: ${error.code} ${error.message}`);
  }
  return text(data?.paid_at);
}

/**
 * The signed-in member's own profile, how their latest membership payment was made, and whether one
 * waits for staff: the session decides whose, so no caller can ask for anyone else's. A visitor is
 * sent to sign in. It reads the session, so call it inside a <Suspense> boundary. Throws if the
 * profile or payments can't be read.
 */
export async function getMyAccount(): Promise<MyAccount> {
  const user = await requireUser(ACCOUNT_PATH);
  const supabase = await createClient();
  const [{ data, error }, latestPayment, waitingSince] = await Promise.all([
    supabase.from("profiles").select(COLUMNS).eq("id", user.id).maybeSingle(),
    // The payment behind the current membership: the latest one that changed it (period_end is set
    // once a payment has), as apply_zeffy_payment counts the latest. Filtered to the member's own,
    // because administrators and membership managers may read everyone's payments.
    supabase
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .eq("profile_id", user.id)
      .not("period_end", "is", null)
      .order("paid_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    waitingPaymentMadeAt(supabase, user.id),
  ]);
  if (error) {
    throw new Error(`Reading the member's profile failed: ${error.code} ${error.message}`);
  }
  if (latestPayment.error) {
    const { code, message } = latestPayment.error;
    throw new Error(`Reading the member's payments failed: ${code} ${message}`);
  }
  // Signing up makes the profile (a trigger on auth.users), so a missing one means nothing has
  // been recorded for them yet: no membership.
  const profile = (data ?? {}) as Record<string, unknown>;
  const payment = (latestPayment.data ?? {}) as Record<string, unknown>;
  const expiresAt = text(profile.expires_at);
  return {
    email: text(profile.email) ?? user.email ?? "",
    firstName: text(profile.first_name),
    lastName: text(profile.last_name),
    phone: text(profile.phone),
    level: isMembershipLevel(profile.level) ? profile.level : null,
    expiresAt,
    autoRenew: profile.auto_renew === true,
    joinedAt: text(profile.joined_at),
    paidOnline: payment.kind === "zeffy" && payment.zeffy_type === "online",
    paymentInReview: waitingPaymentCounts(waitingSince, expiresAt),
  };
}

/** The signed-in member's address and membership, for a page anyone can open. */
export type MyMembership = MembershipFacts & {
  /** Their user id (profiles.id). */
  memberId: string;
  /** The address they sign in with. */
  email: string;
  /** Their payment waits on the payment review list, as in MyAccount. */
  paymentInReview: boolean;
};

const MEMBERSHIP_COLUMNS = "email, level, expires_at, auto_renew";

/**
 * The signed-in member's own address and membership, and whether a payment of theirs waits for staff,
 * or null for a visitor (and wherever Supabase isn't set up, such as a design preview). Unlike
 * getMyAccount, it never sends anyone to sign in: the Membership Benefits & Join page (backlog M-4)
 * uses it to greet members. It reads the session, so call it inside a <Suspense> boundary. Throws if
 * the profile or payments can't be read.
 */
export async function findMyMembership(): Promise<MyMembership | null> {
  if (!readSupabaseConfig()) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const [{ data, error }, waitingSince] = await Promise.all([
    supabase.from("profiles").select(MEMBERSHIP_COLUMNS).eq("id", user.id).maybeSingle(),
    waitingPaymentMadeAt(supabase, user.id),
  ]);
  if (error) {
    throw new Error(`Reading the member's profile failed: ${error.code} ${error.message}`);
  }
  const profile = (data ?? {}) as Record<string, unknown>;
  const expiresAt = text(profile.expires_at);
  return {
    memberId: user.id,
    email: text(profile.email) ?? user.email ?? "",
    level: isMembershipLevel(profile.level) ? profile.level : null,
    expiresAt,
    autoRenew: profile.auto_renew === true,
    paymentInReview: waitingPaymentCounts(waitingSince, expiresAt),
  };
}
