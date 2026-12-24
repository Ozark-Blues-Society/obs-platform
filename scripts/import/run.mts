/**
 * Takes the planned members to the website's database, one at a time: on a dry run it only reads
 * what each one would get; with `write` it makes the accounts and records the memberships. Running
 * it again changes nothing for a member already imported.
 */
import type { PlannedMember } from "./plan.mts";

/** The database, as the import uses it (supabase-store.mts; a fake one in the tests). */
export interface ImportStore {
  /** The profiles with this address, whatever its case (members_with_email). */
  profilesWithEmail(email: string): Promise<{ id: string; expiresAt: string | null }[]>;
  /** The member's import payment and the expiry it gave, if they have one. */
  importPayment(profileId: string): Promise<{ id: string; periodEnd: string | null } | null>;
  /**
   * Makes a confirmed account with this address (Supabase Auth's admin API), and with it the
   * profile. Returns its id, or "exists" when Auth has an account with the address already.
   */
  createAccount(email: string): Promise<{ id: string } | "exists">;
  /** record_import_payment: records the membership, unless the member has one. */
  recordImport(
    profileId: string,
    member: PlannedMember,
  ): Promise<"imported" | "already_imported" | "has_membership">;
}

export type Outcome =
  /** A new account, with the membership. */
  | "new_account"
  /** The membership, on an account the member already had without one. */
  | "existing_account"
  /** Imported before: nothing changes. */
  | "already_imported"
  /** The member has a membership on the website already (Zeffy, check or cash): not changed. */
  | "has_membership"
  /** Two profiles have the address: not changed. */
  | "shared_email"
  | "failed";

export interface MemberResult {
  row: number;
  memberNumber: string | null;
  outcome: Outcome;
  /** Already imported, with an expiry other than the export's now. */
  otherExpiry?: true;
  /** Why it failed: never the member's details. */
  error?: string;
}

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

async function importMember(
  store: ImportStore,
  member: PlannedMember,
  write: boolean,
): Promise<Omit<MemberResult, "row" | "memberNumber">> {
  let profiles = await store.profilesWithEmail(member.email);
  if (profiles.length > 1) return { outcome: "shared_email" };

  let created = false;
  if (profiles.length === 0) {
    if (!write) return { outcome: "new_account" };
    const account = await store.createAccount(member.email);
    if (account === "exists") {
      // Made since the look-up (another run?), or an account whose profile is gone.
      profiles = await store.profilesWithEmail(member.email);
      if (profiles.length !== 1) {
        return {
          outcome: "failed",
          error: "Supabase Auth has an account with this address, but no profile has it.",
        };
      }
    } else {
      profiles = [{ id: account.id, expiresAt: null }];
      created = true;
    }
  }

  const [profile] = profiles;
  if (!created) {
    const payment = await store.importPayment(profile.id);
    if (payment) {
      const same =
        payment.periodEnd !== null && Date.parse(payment.periodEnd) === member.expiresAt.getTime();
      return same
        ? { outcome: "already_imported" }
        : { outcome: "already_imported", otherExpiry: true };
    }
    if (profile.expiresAt !== null) return { outcome: "has_membership" };
    if (!write) return { outcome: "existing_account" };
  }

  // The function checks both again, with the member's row locked: another run, or a Zeffy payment
  // applied since the look-up, wins.
  const outcome = await store.recordImport(profile.id, member);
  if (outcome === "imported") return { outcome: created ? "new_account" : "existing_account" };
  return { outcome };
}

/**
 * Imports the planned members in order, or on a dry run (`write` false) works out what each would
 * get. A member that fails doesn't stop the rest.
 */
export async function runImport(
  members: readonly PlannedMember[],
  store: ImportStore,
  { write }: { write: boolean },
): Promise<MemberResult[]> {
  const results: MemberResult[] = [];
  for (const member of members) {
    const { row, memberNumber } = member;
    try {
      results.push({ row, memberNumber, ...(await importMember(store, member, write)) });
    } catch (cause) {
      results.push({ row, memberNumber, outcome: "failed", error: message(cause) });
    }
  }
  return results;
}
