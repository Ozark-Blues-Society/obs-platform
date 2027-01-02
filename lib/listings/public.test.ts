// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VISITOR, type Viewer } from "@/lib/members/access";

const VIEWER_ID = "00000000-0000-4000-8100-000000000031";
const POSTER_ID = "00000000-0000-4000-8100-000000000014";
const LISTING_ID = "00000000-0000-4000-8200-000000000003";
const PHOTO_PATHS = [1, 2, 3].map(
  (n) => `${POSTER_ID}/9b1e7c58-4f8e-4d7e-9a43-00000000000${n}.jpg`,
);

// Stand-ins for Supabase, as the viewer (`member`, or a visitor when `signedIn` is false) and with
// the service role (`admin`). Every call is recorded in `calls`.
const { db, query } = vi.hoisted(() => {
  const db = {
    signedIn: true,
    viewerId: "",
    /** What the listings read finds: rows for the list, one row (or null) for a page. */
    listings: [] as object[],
    listing: null as object | null,
    listingsError: null as { code: string; message: string } | null,
    profiles: [] as object[],
    profile: null as object | null,
    /** The signed-in viewer's own profile, which the member client reads for the form's defaults. */
    viewerProfile: null as object | null,
    profileError: null as { code: string; message: string } | null,
    /** Paths whose signing fails, as for a photo replaced in Storage. */
    unsignable: [] as string[],
    calls: [] as unknown[][],
  };
  type Result = { data: unknown; error: unknown };
  const result = (client: string, table: string, single: boolean): Result => {
    if (table === "listings") {
      return { data: single ? db.listing : db.listings, error: db.listingsError };
    }
    if (client === "member") return { data: db.viewerProfile, error: null };
    return { data: single ? db.profile : db.profiles, error: db.profileError };
  };
  const query = (client: string, table: string) => {
    const record =
      (name: string) =>
      (...args: unknown[]) => (db.calls.push([client, table, name, ...args]), builder);
    const builder = {
      select: record("select"),
      eq: record("eq"),
      gt: record("gt"),
      in: record("in"),
      order: record("order"),
      maybeSingle: async () => result(client, table, true),
      then: (resolve: (value: Result) => unknown) =>
        Promise.resolve(result(client, table, false)).then(resolve),
    };
    return builder;
  };
  return { db, query };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        db.signedIn
          ? { data: { claims: { sub: db.viewerId, email: "jo.ames@example.com" } }, error: null }
          : { data: null, error: null },
    },
    from: (table: string) => query("member", table),
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string, seconds: number, options: object) => {
          db.calls.push(["member", "storage", bucket, path, seconds, options]);
          return db.unsignable.includes(path)
            ? { data: null, error: { message: "Object not found" } }
            : { data: { signedUrl: `https://storage.example.org/${path}?token=t` }, error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: (table: string) => query("admin", table) }),
}));
const { getViewer } = vi.hoisted(() => ({ getViewer: vi.fn<() => Promise<Viewer>>() }));
vi.mock("@/lib/members/viewer", () => ({ getViewer }));

const { contactFor, getLiveListing, profilePhone, readClassifieds } = await import("./public");

/** The viewer as a member whose membership ends `days` from now (or ended, when negative). */
const memberFor = (days: number): Viewer => ({
  kind: "member",
  userId: VIEWER_ID,
  level: "individual",
  expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
});

const ROW = {
  id: LISTING_ID,
  profile_id: POSTER_ID,
  category: "gear",
  title: "Tweed-style 1x12 tube amp, 15 W",
  body: "Hand-wired.",
  price: 650,
  approved_at: "2026-11-08T18:00:00+00:00",
  photo_paths: [] as string[],
  photo_versions: [] as (string | null)[],
  contact_pref: "email",
};

const adminSelects = () =>
  db.calls.filter((call) => call[0] === "admin" && call[2] === "select").map((call) => call[3]);

beforeEach(() => {
  db.signedIn = true;
  db.viewerId = VIEWER_ID;
  db.listings = [];
  db.listing = { ...ROW };
  db.listingsError = null;
  db.profiles = [];
  db.profile = { first_name: "Lou", last_name: "Tate", phone: "(479) 555-0142" };
  db.profileError = null;
  db.viewerProfile = { first_name: "Jo", last_name: "Ames" };
  db.unsignable = [];
  db.calls = [];
  getViewer.mockReset().mockResolvedValue(memberFor(30));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("readClassifieds", () => {
  /** The categories the listings read asked for, or none when nothing was read. */
  const categoriesRead = () =>
    db.calls.filter((call) => call[1] === "listings" && call[2] === "in").map((call) => call[4]);

  it("reads the live listings, newest first, with their posters' names", async () => {
    db.listings = [
      { ...ROW, id: "a", profile_id: POSTER_ID },
      { ...ROW, id: "b", profile_id: VIEWER_ID },
    ];
    db.profiles = [{ id: POSTER_ID, first_name: "Lou", last_name: "Tate" }];

    const { listings, locked, signedIn } = await readClassifieds(null);

    expect({ locked, signedIn }).toEqual({ locked: null, signedIn: true });
    expect(listings.map(({ id, poster }) => [id, poster])).toEqual([
      ["a", "Lou T."],
      ["b", null],
    ]);
    expect(listings[0]).toEqual({
      id: "a",
      category: "gear",
      title: ROW.title,
      body: ROW.body,
      price: 650,
      postedAt: ROW.approved_at,
      poster: "Lou T.",
    });
    expect(db.calls).toContainEqual(["member", "listings", "eq", "status", "live"]);
    expect(db.calls).toContainEqual(["member", "listings", "gt", "expires_at", expect.any(String)]);
    expect(db.calls).toContainEqual([
      "member",
      "listings",
      "order",
      "approved_at",
      { ascending: false },
    ]);
    // Names only: never an address or a phone number.
    expect(adminSelects()).toEqual(["id, first_name, last_name"]);
  });

  it("asks for every category for an active member, or for the one they picked", async () => {
    await readClassifieds(null);
    await readClassifieds("member_connect");
    expect(categoriesRead()).toEqual([
      ["musicians_wanted", "gear", "member_connect"],
      ["member_connect"],
    ]);
  });

  it.each([
    ["a visitor", () => VISITOR, "sign-in"],
    ["a member whose membership has ended", () => memberFor(-1), "renew"],
  ])(
    "locks Member Connect for %s without reading it, and leaves it out of All",
    async (...given) => {
      const [, viewer, reason] = given;
      getViewer.mockResolvedValue(viewer());
      db.listings = [{ ...ROW, category: "member_connect" }];

      expect(await readClassifieds("member_connect")).toEqual({
        listings: [],
        locked: reason,
        signedIn: viewer().kind === "member",
      });
      expect(db.calls).toEqual([]);

      await readClassifieds(null);
      expect(categoriesRead()).toEqual([["musicians_wanted", "gear"]]);
    },
  );

  it("throws when the listings, or who is asking, can't be read", async () => {
    db.listingsError = { code: "57014", message: "canceling statement due to statement timeout" };
    await expect(readClassifieds(null)).rejects.toThrow("Reading the live listings failed");
    getViewer.mockRejectedValue(new Error("Reading the member's profile failed"));
    await expect(readClassifieds(null)).rejects.toThrow("Reading the member's profile failed");
  });

  it("still lists the listings when the names can't be read", async () => {
    db.listings = [{ ...ROW }];
    db.profileError = { code: "57014", message: "timeout" };
    expect((await readClassifieds(null)).listings[0].poster).toBeNull();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("getLiveListing", () => {
  it("doesn't read anything for an address no listing could have", async () => {
    expect(await getLiveListing("amp")).toBeNull();
    expect(db.calls).toEqual([]);
  });

  it("finds only a live listing", async () => {
    db.listing = null;
    expect(await getLiveListing(LISTING_ID)).toBeNull();
    expect(db.calls).toContainEqual(["member", "listings", "eq", "id", LISTING_ID]);
    expect(db.calls).toContainEqual(["member", "listings", "eq", "status", "live"]);
    expect(db.calls).toContainEqual(["member", "listings", "gt", "expires_at", expect.any(String)]);
  });

  it("lets a visitor write to a poster who chose email, with an empty form, and never reads the number", async () => {
    db.signedIn = false;

    const listing = await getLiveListing(LISTING_ID);

    expect(listing).toMatchObject({
      poster: "Lou T.",
      photos: [],
      contact: { kind: "message", defaults: { name: "", email: "" } },
    });
    expect(JSON.stringify(listing)).not.toContain("555-0142");
    expect(adminSelects()).toEqual(["first_name, last_name"]);
    expect(db.calls.some((call) => call[0] === "member" && call[1] === "profiles")).toBe(false);
  });

  it("gives a visitor the number of a poster who asked for calls: it's public (decision 0025)", async () => {
    db.signedIn = false;
    db.listing = { ...ROW, contact_pref: "phone" };

    expect(await getLiveListing(LISTING_ID)).toMatchObject({
      poster: "Lou T.",
      contact: { kind: "phone", phone: "(479) 555-0142" },
    });
    expect(adminSelects()).toEqual(["first_name, last_name, phone"]);
    expect(db.calls.some((call) => call[0] === "member" && call[1] === "profiles")).toBe(false);
  });

  it("gives a signed-in viewer the number of a poster who asked for calls", async () => {
    db.listing = { ...ROW, contact_pref: "phone" };
    expect((await getLiveListing(LISTING_ID))?.contact).toEqual({
      kind: "phone",
      phone: "(479) 555-0142",
    });
    expect(adminSelects()).toEqual(["first_name, last_name, phone"]);
  });

  it("lets everyone write when the poster asked for calls but has no number any more", async () => {
    db.listing = { ...ROW, contact_pref: "phone" };
    db.profile = { first_name: "Lou", last_name: "Tate", phone: " " };
    expect((await getLiveListing(LISTING_ID))?.contact).toMatchObject({ kind: "message" });
    db.signedIn = false;
    expect((await getLiveListing(LISTING_ID))?.contact).toMatchObject({ kind: "message" });
  });

  it("fills in a signed-in viewer's own name and address for a poster who chose email", async () => {
    expect((await getLiveListing(LISTING_ID))?.contact).toEqual({
      kind: "message",
      defaults: { name: "Jo Ames", email: "jo.ames@example.com" },
    });
    expect(adminSelects()).toEqual(["first_name, last_name"]);
    expect(db.calls).toContainEqual(["member", "profiles", "eq", "id", VIEWER_ID]);
  });

  it("tells the poster it's their own listing", async () => {
    db.viewerId = POSTER_ID;
    db.listing = { ...ROW, contact_pref: "phone" };
    expect((await getLiveListing(LISTING_ID))?.contact).toEqual({ kind: "own" });
    expect(adminSelects()).toEqual(["first_name, last_name"]);
  });

  it("lets everyone write, with no name, when the poster can't be read", async () => {
    db.listing = { ...ROW, contact_pref: "phone" };
    db.profileError = { code: "57014", message: "timeout" };
    expect(await getLiveListing(LISTING_ID)).toMatchObject({
      poster: null,
      contact: { kind: "message" },
    });
  });

  const linkTo = (path: string) => `https://storage.example.org/${path}?token=t`;
  const signed = () =>
    db.calls.filter((call) => call[1] === "storage").map((call) => call.slice(2));

  it("links to each photo as the moderator approved it: that version, for an hour", async () => {
    db.listing = { ...ROW, photo_paths: PHOTO_PATHS, photo_versions: ["v1", "v2", "v3"] };
    expect((await getLiveListing(LISTING_ID))?.photos).toEqual(PHOTO_PATHS.map(linkTo));
    expect(signed()).toEqual(
      PHOTO_PATHS.map((path, n) => ["listing-photos", path, 3600, { versionId: `v${n + 1}` }]),
    );
  });

  it("leaves out a photo replaced since, and one the listing keeps no version of", async () => {
    db.listing = { ...ROW, photo_paths: PHOTO_PATHS, photo_versions: ["v1", null, "v3"] };
    db.unsignable = [PHOTO_PATHS[0]];
    expect((await getLiveListing(LISTING_ID))?.photos).toEqual([linkTo(PHOTO_PATHS[2])]);
    expect(signed().map(([, path]) => path)).toEqual([PHOTO_PATHS[0], PHOTO_PATHS[2]]);
  });

  it("throws when the listing can't be read", async () => {
    db.listingsError = { code: "57014", message: "timeout" };
    await expect(getLiveListing(LISTING_ID)).rejects.toThrow(`Reading listing ${LISTING_ID}`);
  });
});

describe("contactFor and profilePhone", () => {
  const row = { profile_id: POSTER_ID, contact_pref: "phone" as const };
  const viewer = { id: VIEWER_ID, email: "jo.ames@example.com" };
  const defaults = { name: "Jo Ames", email: "jo.ames@example.com" };
  const empty = { name: "", email: "" };

  it("picks how the viewer reaches the poster", () => {
    // A poster who asked for calls: the number, for a visitor as for a member (decision 0025).
    for (const who of [null, viewer]) {
      expect(contactFor(row, who, "(479) 555-0142", who ? defaults : empty)).toEqual({
        kind: "phone",
        phone: "(479) 555-0142",
      });
    }
    expect(contactFor(row, { ...viewer, id: POSTER_ID }, "(479) 555-0142", defaults)).toEqual({
      kind: "own",
    });
    // No number on the profile any more, or a poster who chose email: everyone writes.
    expect(contactFor(row, viewer, null, defaults)).toEqual({ kind: "message", defaults });
    expect(contactFor(row, null, null, empty)).toEqual({ kind: "message", defaults: empty });
    const byEmail = { ...row, contact_pref: "email" as const };
    expect(contactFor(byEmail, viewer, "(479) 555-0142", defaults)).toEqual({
      kind: "message",
      defaults,
    });
    expect(contactFor(byEmail, null, "(479) 555-0142", empty)).toEqual({
      kind: "message",
      defaults: empty,
    });
  });

  it("reads a profile's number, or none", () => {
    expect(profilePhone(" (479) 555-0142 ")).toBe("(479) 555-0142");
    expect(profilePhone("  ")).toBeNull();
    expect(profilePhone(null)).toBeNull();
  });
});
