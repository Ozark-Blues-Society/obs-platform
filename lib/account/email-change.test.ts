// @vitest-environment node
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

const MEMBER_ID = "00000000-0000-4000-8100-000000000002";
const OLD_EMAIL = "jordan.ellis@example.com";
const NEW_EMAIL = "jordan.blues@example.org";

type Row = Record<string, unknown> | null;
type DbError = { code: string; message: string } | null;

// Stand-ins for the services and the database. The record of address changes answers `change`,
// the profile `profile`; every query's table, filters and order are recorded.
const db = vi.hoisted(() => ({
  change: null as Row,
  changeError: null as DbError,
  profile: null as Row,
  profileError: null as DbError,
  noSecretKey: false,
  queries: [] as { table: string; calls: string[] }[],
}));
const zeffyOn = vi.hoisted(() => ({ value: true }));
const sync = vi.hoisted(() => vi.fn(async () => "off" as const));
const move = vi.hoisted(() => vi.fn(async () => "moved" as const));

vi.mock("@/lib/mailerlite/on-change", () => ({ syncMembersToMailerLite: sync }));
vi.mock("@/lib/zeffy/contacts", () => ({ moveZeffyContact: move }));
vi.mock("@/lib/zeffy/client", () => ({
  getZeffyClient: () => (zeffyOn.value ? {} : null),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    if (db.noSecretKey) throw new Error("SUPABASE_SECRET_KEY isn't set");
    return {
      from: (table: string) => {
        const query = { table, calls: [] as string[] };
        db.queries.push(query);
        const builder = {
          select: (columns: string) => (query.calls.push(`select ${columns}`), builder),
          eq: (column: string, value: unknown) => (
            query.calls.push(`eq ${column} ${value}`),
            builder
          ),
          order: (column: string, { ascending }: { ascending: boolean }) => (
            query.calls.push(`order ${column} ${ascending ? "asc" : "desc"}`),
            builder
          ),
          limit: (count: number) => (query.calls.push(`limit ${count}`), builder),
          maybeSingle: async () =>
            table === "email_address_changes"
              ? { data: db.changeError ? null : db.change, error: db.changeError }
              : { data: db.profileError ? null : db.profile, error: db.profileError },
        };
        return builder;
      },
    };
  },
}));

const { followEmailChange } = await import("./email-change");

describe("followEmailChange", () => {
  let error: MockInstance<typeof console.error>;

  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    zeffyOn.value = true;
    Object.assign(db, {
      change: { old_email: OLD_EMAIL, new_email: NEW_EMAIL },
      changeError: null,
      profile: { email: NEW_EMAIL, first_name: "Jordan", last_name: "Ellis", phone: "" },
      profileError: null,
      noSecretKey: false,
      queries: [],
    });
    sync.mockClear();
    move.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The one line logged, checked for the member's addresses. */
  function loggedLine(): string {
    expect(error).toHaveBeenCalledOnce();
    const line = inspect(error.mock.calls[0]);
    expect(line).toContain(MEMBER_ID);
    expect(line).not.toContain(OLD_EMAIL);
    expect(line).not.toContain(NEW_EMAIL);
    return line;
  }

  it("syncs the member to MailerLite, which gives their subscriber the new address", async () => {
    sync.mockResolvedValueOnce({
      synced: 1,
      removed: 0,
      claimedElsewhere: 0,
      deferred: 0,
      failed: 0,
      errors: [],
    } as never);

    const followed = await followEmailChange(MEMBER_ID, NEW_EMAIL);

    expect(sync).toHaveBeenCalledExactlyOnceWith([MEMBER_ID]);
    expect(followed.mailerLite).toMatchObject({ synced: 1 });
  });

  it("moves the Zeffy contact from the address the record of changes has, with the profile's details", async () => {
    expect(await followEmailChange(MEMBER_ID, NEW_EMAIL)).toEqual({
      mailerLite: "off",
      zeffy: "moved",
    });

    expect(move).toHaveBeenCalledExactlyOnceWith(
      {
        profileId: MEMBER_ID,
        email: NEW_EMAIL,
        firstName: "Jordan",
        lastName: "Ellis",
        phone: null,
      },
      OLD_EMAIL,
    );
    // The member's latest change of address, and their profile.
    expect(db.queries).toEqual([
      {
        table: "email_address_changes",
        calls: [
          "select old_email, new_email",
          `eq profile_id ${MEMBER_ID}`,
          "order changed_at desc",
          "order id desc",
          "limit 1",
        ],
      },
      {
        table: "profiles",
        calls: ["select email, first_name, last_name, phone", `eq id ${MEMBER_ID}`],
      },
    ]);
    expect(error).not.toHaveBeenCalled();
  });

  it("matches the confirmed address whatever its case", async () => {
    db.change = { old_email: OLD_EMAIL, new_email: "Jordan.Blues@Example.org" };

    expect((await followEmailChange(MEMBER_ID, NEW_EMAIL)).zeffy).toBe("moved");
  });

  it("reads nothing while Zeffy is off", async () => {
    zeffyOn.value = false;

    expect(await followEmailChange(MEMBER_ID, NEW_EMAIL)).toEqual({
      mailerLite: "off",
      zeffy: "off",
    });

    expect(db.queries).toEqual([]);
    expect(move).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledOnce();
  });

  it.each<[string, () => void]>([
    [
      "the latest change is to another address (made in the Supabase dashboard since, say)",
      () => {
        db.change = { old_email: NEW_EMAIL, new_email: "jordan.third@example.org" };
      },
    ],
    [
      "there's no record of a change",
      () => {
        db.change = null;
      },
    ],
    [
      "the profile is gone",
      () => {
        db.profile = null;
      },
    ],
  ])("leaves the Zeffy contact alone, and logs it, when %s", async (_case, arrange) => {
    arrange();

    expect((await followEmailChange(MEMBER_ID, NEW_EMAIL)).zeffy).toBe("failed");

    expect(move).not.toHaveBeenCalled();
    expect(loggedLine()).toContain("isn't the one just confirmed");
  });

  it.each<[string, () => void, string]>([
    [
      "the record can't be read",
      () => {
        db.changeError = { code: "57014", message: "canceling statement due to statement timeout" };
      },
      "reading the address change: 57014",
    ],
    [
      "the profile can't be read",
      () => {
        db.profileError = { code: "PGRST301", message: "JWT expired" };
      },
      "reading the profile: PGRST301",
    ],
    [
      "the service role isn't configured",
      () => {
        db.noSecretKey = true;
      },
      "SUPABASE_SECRET_KEY isn't set",
    ],
  ])(
    "logs why the move failed, without addresses, and never throws, when %s",
    async (_case, arrange, why) => {
      arrange();

      expect((await followEmailChange(MEMBER_ID, NEW_EMAIL)).zeffy).toBe("failed");

      expect(move).not.toHaveBeenCalled();
      expect(loggedLine()).toContain(why);
      // MailerLite's sync goes ahead whatever happens to the move.
      expect(sync).toHaveBeenCalledOnce();
    },
  );
});
