// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { LinkedVenue } from "@/sanity/content/venues";
import { VENUE_DIRECTOR_MESSAGES } from "./venue-directors-state";

const ADMIN_ID = "00000000-0000-4000-8100-000000000001";
const GRACE_ID = "00000000-0000-4000-8100-000000000027";
const DAY = 24 * 60 * 60 * 1000;

type DbError = { code: string; message: string } | null;
type Query = {
  table: string;
  op: "select" | "insert" | "delete";
  columns?: string;
  filters: object;
  values?: object;
};

// A stand-in for Supabase. The caller is signed in as ADMIN_ID with `callerRoles`; a profile
// lookup finds `profile`; inserts and deletes answer with the errors and rows set here. Every
// query is recorded in `queries`.
const db = vi.hoisted(() => ({
  signedIn: true,
  callerRoles: [] as string[],
  profile: null as object | null,
  lookupError: null as DbError,
  insertError: null as DbError,
  deleted: [] as object[],
  deleteError: null as DbError,
  queries: [] as Query[],
}));
// What Sanity says has become of each venue; a venue it doesn't list is deleted.
const sanity = vi.hoisted(() => ({
  venues: {} as Record<string, LinkedVenue>,
  failure: null as Error | null,
}));

vi.mock("next/cache", () => ({ refresh: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        db.signedIn
          ? { data: { claims: { sub: ADMIN_ID, email: "avery.collins@example.com" } }, error: null }
          : { data: null, error: null },
    },
    from: (table: string) => {
      const query: Query = { table, op: "select", filters: {} };
      const answer = () => {
        db.queries.push(query);
        if (query.op === "insert") return { data: null, error: db.insertError };
        if (query.op === "delete") return { data: db.deleted, error: db.deleteError };
        if (table === "profiles") return { data: db.profile, error: db.lookupError };
        return { data: db.callerRoles.map((role) => ({ role })), error: null };
      };
      const builder = {
        select: (columns: string) => {
          query.columns = columns;
          return builder;
        },
        eq: (column: string, value: unknown) => {
          query.filters = { ...query.filters, [column]: value };
          return builder;
        },
        insert: (values: object) => {
          Object.assign(query, { op: "insert", values });
          return builder;
        },
        delete: () => {
          query.op = "delete";
          return builder;
        },
        maybeSingle: async () => answer(),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
      };
      return builder;
    },
  }),
}));

vi.mock("@/sanity/content/venues", () => ({
  lookUpVenues: vi.fn(async (ids: string[]) => {
    if (sanity.failure) throw sanity.failure;
    return new Map(
      ids.map((id) => [id, sanity.venues[id] ?? { id, status: "deleted", name: null }]),
    );
  }),
}));

const { refresh } = await import("next/cache");
const { lookUpVenues } = await import("@/sanity/content/venues");
const { addVenueDirector, removeVenueDirector } = await import("./venue-director-actions");

const GRACE = {
  id: GRACE_ID,
  first_name: "Grace",
  last_name: "Holloway",
  email: "grace.holloway@example.com",
  level: "business",
  expires_at: new Date(Date.now() + 190 * DAY).toISOString(),
};
const RIVERSIDE: LinkedVenue = {
  id: "fixture-venue-riverside-tap",
  status: "published",
  name: "The Riverside Tap",
  slug: "riverside-tap",
};
const MILL: LinkedVenue = { id: "venue-mill", status: "unpublished", name: "Old Mill Music Hall" };

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.set(name, value);
  }
  return formData;
}

const changes = () => db.queries.filter((query) => query.op !== "select");

let error: MockInstance<typeof console.error>;

beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(db, {
    signedIn: true,
    callerRoles: ["admin"],
    profile: GRACE,
    lookupError: null,
    insertError: null,
    deleted: [{ profiles: GRACE }],
    deleteError: null,
    queries: [],
  });
  sanity.venues = { [RIVERSIDE.id]: RIVERSIDE, [MILL.id]: MILL };
  sanity.failure = null;
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("addVenueDirector", () => {
  const add = (fields: Record<string, string>) =>
    addVenueDirector({ status: "idle" }, form(fields));

  it("links the account with that address to the published venue chosen", async () => {
    await expect(
      add({ email: " Grace.Holloway@Example.com ", venue: RIVERSIDE.id }),
    ).resolves.toEqual({
      status: "added",
      message: "Grace Holloway now directs The Riverside Tap.",
    });

    expect(db.queries).toContainEqual(
      expect.objectContaining({
        table: "profiles",
        filters: { email: "grace.holloway@example.com" },
      }),
    );
    // Who added it and when, the database fills in.
    expect(changes()).toEqual([
      expect.objectContaining({
        table: "venue_directors",
        op: "insert",
        values: { profile_id: GRACE_ID, venue_id: RIVERSIDE.id },
      }),
    ]);
    expect(lookUpVenues).toHaveBeenCalledWith([RIVERSIDE.id]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "a member whose membership has lapsed",
      { expires_at: new Date(Date.now() - DAY).toISOString() },
    ],
    ["a Band member", { level: "band" }],
    ["a member who never paid", { level: null, expires_at: null }],
  ])("links %s, and says they can't add events yet", async (_case, change) => {
    db.profile = { ...GRACE, ...change };

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).resolves.toEqual({
      status: "added",
      message:
        "Grace Holloway now directs The Riverside Tap. They can add events there once they have " +
        "an active Business or Sponsor membership.",
    });
    expect(changes()).toHaveLength(1);
  });

  it.each([
    [
      "no address",
      { email: "  ", venue: RIVERSIDE.id },
      "email",
      VENUE_DIRECTOR_MESSAGES.emailMissing,
    ],
    [
      "a mistyped address",
      { email: "grace@", venue: RIVERSIDE.id },
      "email",
      VENUE_DIRECTOR_MESSAGES.emailInvalid,
    ],
    ["no venue", { email: GRACE.email, venue: "" }, "venue", VENUE_DIRECTOR_MESSAGES.venueMissing],
    [
      "a draft's ID",
      { email: GRACE.email, venue: `drafts.${RIVERSIDE.id}` },
      "venue",
      VENUE_DIRECTOR_MESSAGES.venueGone,
    ],
  ])(
    "explains %s without touching the database or Sanity",
    async (_case, fields, field, message) => {
      await expect(add(fields)).resolves.toMatchObject({
        status: "error",
        field,
        message,
        venue: fields.venue,
      });
      expect(db.queries).toEqual([]);
      expect(lookUpVenues).not.toHaveBeenCalled();
    },
  );

  it("says when no account uses the address", async () => {
    db.profile = null;

    await expect(add({ email: "kelly@example.com", venue: RIVERSIDE.id })).resolves.toEqual({
      status: "error",
      field: "email",
      message: VENUE_DIRECTOR_MESSAGES.noAccount,
      email: "kelly@example.com",
      venue: RIVERSIDE.id,
    });
    expect(changes()).toEqual([]);
  });

  it.each([
    ["unpublished", MILL.id],
    ["deleted", "venue-gone"],
  ])("refuses a venue that has been %s since the page was shown", async (_case, venue) => {
    await expect(add({ email: GRACE.email, venue })).resolves.toMatchObject({
      status: "error",
      field: "venue",
      message: VENUE_DIRECTOR_MESSAGES.venueGone,
    });
    expect(changes()).toEqual([]);
    // The page shows the venues afresh, without that one.
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refuses someone who isn't an administrator before looking anyone up", async () => {
    db.callerRoles = ["membership_manager", "editor"];

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).resolves.toMatchObject({
      status: "error",
      field: null,
      message: VENUE_DIRECTOR_MESSAGES.notAdmin,
    });
    expect(db.queries.map((query) => query.table)).toEqual(["user_roles"]);
    expect(lookUpVenues).not.toHaveBeenCalled();
  });

  it("says when the member already directs the venue", async () => {
    db.insertError = { code: "23505", message: "duplicate key value violates unique constraint" };

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).resolves.toMatchObject({
      field: null,
      message: "Grace Holloway already directs The Riverside Tap.",
    });
    expect(error).not.toHaveBeenCalled();
  });

  it("says so when row level security refuses the link", async () => {
    db.insertError = { code: "42501", message: "new row violates row-level security policy" };

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).resolves.toMatchObject({
      message: VENUE_DIRECTOR_MESSAGES.notAdmin,
    });
  });

  it("logs an unexpected refusal, without the address", async () => {
    db.insertError = { code: "53300", message: "too many connections" };

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).resolves.toMatchObject({
      message: VENUE_DIRECTOR_MESSAGES.unavailable,
    });
    expect(error).toHaveBeenCalledOnce();
    expect(JSON.stringify(error.mock.calls)).not.toContain(GRACE.email);
  });

  it("logs a failed lookup, without the address", async () => {
    db.lookupError = { code: "57014", message: "canceling statement due to statement timeout" };

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).resolves.toMatchObject({
      field: null,
      message: VENUE_DIRECTOR_MESSAGES.unavailable,
    });
    expect(changes()).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
    expect(JSON.stringify(error.mock.calls)).not.toContain(GRACE.email);
  });

  it("adds nothing when Sanity can't say whether the venue is published", async () => {
    sanity.failure = new Error("timeout");

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).resolves.toMatchObject({
      field: null,
      message: VENUE_DIRECTOR_MESSAGES.unavailable,
    });
    expect(changes()).toEqual([]);
  });

  it("sends a visitor to sign in first and changes nothing", async () => {
    db.signedIn = false;

    await expect(add({ email: GRACE.email, venue: RIVERSIDE.id })).rejects.toMatchObject({
      digest: expect.stringContaining(";/sign-in?next=%2Fadmin%2Froles;"),
    });
    expect(db.queries).toEqual([]);
  });
});

describe("removeVenueDirector", () => {
  const remove = (value: string) =>
    removeVenueDirector({ status: "idle" }, form({ remove: value }));

  it("removes the link on the button that was pressed", async () => {
    await expect(remove(`${GRACE_ID}:${RIVERSIDE.id}`)).resolves.toEqual({
      status: "removed",
      message: "Grace Holloway no longer directs The Riverside Tap.",
    });
    expect(changes()).toEqual([
      expect.objectContaining({
        table: "venue_directors",
        op: "delete",
        filters: { profile_id: GRACE_ID, venue_id: RIVERSIDE.id },
        // The table refers to profiles twice: the director's name comes back, not the adder's.
        columns: "profiles!venue_directors_profile_id_fkey(first_name, last_name, email)",
      }),
    ]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("removes a link to a venue that is no longer published, by the name left in its draft", async () => {
    await expect(remove(`${GRACE_ID}:${MILL.id}`)).resolves.toEqual({
      status: "removed",
      message: "Grace Holloway no longer directs Old Mill Music Hall.",
    });
  });

  it("removes a link to a deleted venue", async () => {
    await expect(remove(`${GRACE_ID}:venue-gone`)).resolves.toEqual({
      status: "removed",
      message: "Grace Holloway no longer directs that venue.",
    });
  });

  it("still removes the link when Sanity can't name the venue", async () => {
    sanity.failure = new Error("timeout");

    await expect(remove(`${GRACE_ID}:${RIVERSIDE.id}`)).resolves.toEqual({
      status: "removed",
      message: "Grace Holloway no longer directs that venue.",
    });
    expect(changes()).toHaveLength(1);
  });

  it("says when the link was already gone", async () => {
    db.deleted = [];

    await expect(remove(`${GRACE_ID}:${RIVERSIDE.id}`)).resolves.toEqual({
      status: "error",
      message: VENUE_DIRECTOR_MESSAGES.alreadyRemoved,
    });
  });

  it("logs an unexpected refusal", async () => {
    db.deleteError = { code: "53300", message: "too many connections" };

    await expect(remove(`${GRACE_ID}:${RIVERSIDE.id}`)).resolves.toEqual({
      status: "error",
      message: VENUE_DIRECTOR_MESSAGES.unavailable,
    });
    expect(error).toHaveBeenCalledOnce();
  });

  it("refuses someone who isn't an administrator", async () => {
    db.callerRoles = ["moderator"];

    await expect(remove(`${GRACE_ID}:${RIVERSIDE.id}`)).resolves.toEqual({
      status: "error",
      message: VENUE_DIRECTOR_MESSAGES.notAdmin,
    });
    expect(changes()).toEqual([]);
  });

  it.each([
    ["a made-up request", `everyone:${RIVERSIDE.id}`],
    ["a draft", `${GRACE_ID}:drafts.${RIVERSIDE.id}`],
  ])("ignores %s", async (_case, value) => {
    await expect(remove(value)).resolves.toEqual({
      status: "error",
      message: VENUE_DIRECTOR_MESSAGES.unavailable,
    });
    expect(db.queries).toEqual([]);
  });

  it("sends a visitor to sign in first and changes nothing", async () => {
    db.signedIn = false;

    await expect(remove(`${GRACE_ID}:${RIVERSIDE.id}`)).rejects.toMatchObject({
      digest: expect.stringContaining(";/sign-in?next=%2Fadmin%2Froles;"),
    });
    expect(db.queries).toEqual([]);
  });
});
