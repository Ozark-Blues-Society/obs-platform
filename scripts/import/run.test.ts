// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_MAPPING } from "./cli.mts";
import { parseCsv } from "./csv.mts";
import { parseMapping } from "./mapping.mts";
import { planImport, type PlannedMember } from "./plan.mts";
import { runImport, type ImportStore } from "./run.mts";

const NOW = new Date("2026-12-11T18:00:00Z");

function members(...emails: string[]): PlannedMember[] {
  const csv = `Email,Member Type,Expiration Date\n${emails.map((e) => `${e},Band,03/31/2027`).join("\n")}\n`;
  return planImport(parseCsv(csv), parseMapping(readFileSync(DEFAULT_MAPPING, "utf8")), NOW)
    .members;
}

type Profile = { id: string; email: string; expiresAt: string | null };

/** The database as record_import_payment and Supabase Auth treat it, in memory. */
class FakeStore implements ImportStore {
  profiles: Profile[] = [];
  /** Import payments by profile id: the expiry each gave. */
  imports = new Map<string, string>();
  /** Addresses Auth has an account for without a profile. */
  orphans = new Set<string>();
  writes: string[] = [];
  failFor = new Set<string>();

  add(email: string, expiresAt: string | null = null): Profile {
    const profile = { id: `p${this.profiles.length + 1}`, email, expiresAt };
    this.profiles.push(profile);
    return profile;
  }

  async profilesWithEmail(email: string) {
    if (this.failFor.has(email)) throw new Error("Looking up the address failed: 08006 offline");
    return this.profiles
      .filter((p) => p.email.toLowerCase() === email.toLowerCase())
      .map(({ id, expiresAt }) => ({ id, expiresAt }));
  }

  async importPayment(profileId: string) {
    const periodEnd = this.imports.get(profileId);
    return periodEnd === undefined ? null : { id: `pay-${profileId}`, periodEnd };
  }

  async createAccount(email: string) {
    this.writes.push(`account ${email}`);
    if (this.orphans.has(email) || this.profiles.some((p) => p.email === email)) return "exists";
    return { id: this.add(email).id };
  }

  async recordImport(profileId: string, member: PlannedMember) {
    this.writes.push(`import ${profileId}`);
    const profile = this.profiles.find((p) => p.id === profileId)!;
    if (this.imports.has(profileId)) return "already_imported";
    if (profile.expiresAt !== null) return "has_membership";
    profile.expiresAt = member.expiresAt.toISOString();
    this.imports.set(profileId, profile.expiresAt);
    return "imported";
  }
}

const outcomes = (results: Awaited<ReturnType<typeof runImport>>) =>
  results.map(({ row, outcome, otherExpiry }) =>
    otherExpiry ? [row, outcome, "other expiry"] : [row, outcome],
  );

describe("runImport", () => {
  it("on a dry run, reads what each member would get and writes nothing", async () => {
    const store = new FakeStore();
    store.add("old.account@example.com");
    store.add("zeffy.member@example.com", "2027-06-01T17:00:00.000Z");
    store.add("twice@example.com");
    store.add("TWICE@example.com");
    const imported = store.add("imported@example.com");
    store.imports.set(imported.id, members("x@example.com")[0].expiresAt.toISOString());

    const results = await runImport(
      members(
        "new@example.com",
        "old.account@example.com",
        "zeffy.member@example.com",
        "twice@example.com",
        "imported@example.com",
      ),
      store,
      { write: false },
    );
    expect(outcomes(results)).toEqual([
      [2, "new_account"],
      [3, "existing_account"],
      [4, "has_membership"],
      [5, "shared_email"],
      [6, "already_imported"],
    ]);
    expect(store.writes).toEqual([]);
  });

  it("makes accounts and records memberships, and a second run changes nothing", async () => {
    const store = new FakeStore();
    store.add("old.account@example.com");
    const planned = members("new@example.com", "old.account@example.com");

    expect(outcomes(await runImport(planned, store, { write: true }))).toEqual([
      [2, "new_account"],
      [3, "existing_account"],
    ]);
    expect(store.writes).toEqual(["account new@example.com", "import p2", "import p1"]);
    expect([...store.imports.values()]).toEqual([
      "2027-04-01T04:59:59.999Z",
      "2027-04-01T04:59:59.999Z",
    ]);

    store.writes = [];
    expect(outcomes(await runImport(planned, store, { write: true }))).toEqual([
      [2, "already_imported"],
      [3, "already_imported"],
    ]);
    expect(store.writes).toEqual([]);
  });

  it("says when a member was imported before with another expiry, and leaves it", async () => {
    const store = new FakeStore();
    const profile = store.add("member@example.com", "2026-06-01T04:59:59.999Z");
    store.imports.set(profile.id, "2026-06-01T04:59:59.999Z");
    for (const write of [false, true]) {
      expect(outcomes(await runImport(members("member@example.com"), store, { write }))).toEqual([
        [2, "already_imported", "other expiry"],
      ]);
    }
    expect(store.writes).toEqual([]);
  });

  it("looks again when Auth has the address already, and fails the member if no profile has it", async () => {
    const store = new FakeStore();
    store.orphans.add("orphan@example.com");
    // Another run makes this account just after the first look-up.
    const lookUp = store.profilesWithEmail.bind(store);
    let raced = false;
    store.profilesWithEmail = async (email) => {
      const found = await lookUp(email);
      if (email === "raced@example.com" && !raced) {
        raced = true;
        store.add(email);
      }
      return found;
    };
    const results = await runImport(
      [...members("raced@example.com"), ...members("orphan@example.com")],
      store,
      { write: true },
    );
    expect(outcomes(results)).toEqual([
      [2, "existing_account"],
      [2, "failed"],
    ]);
    expect(results[1].error).toBe(
      "Supabase Auth has an account with this address, but no profile has it.",
    );
  });

  it("keeps going after a member fails, with the reason and no details of theirs", async () => {
    const store = new FakeStore();
    store.failFor.add("broken@example.com");
    const results = await runImport(members("broken@example.com", "fine@example.com"), store, {
      write: true,
    });
    expect(outcomes(results)).toEqual([
      [2, "failed"],
      [3, "new_account"],
    ]);
    expect(results[0].error).toBe("Looking up the address failed: 08006 offline");
  });

  it("goes by the function's answer when the member changed since the look-up", async () => {
    const store = new FakeStore();
    const profile = store.add("paid.meanwhile@example.com");
    const record = store.recordImport.bind(store);
    store.recordImport = async (profileId, member) => {
      profile.expiresAt = "2027-12-11T18:00:00.000Z"; // A Zeffy payment applied just now.
      return record(profileId, member);
    };
    expect(
      outcomes(await runImport(members("paid.meanwhile@example.com"), store, { write: true })),
    ).toEqual([[2, "has_membership"]]);
    expect(store.imports.size).toBe(0);
  });
});
