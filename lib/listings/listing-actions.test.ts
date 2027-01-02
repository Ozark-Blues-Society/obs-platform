// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LISTING_MESSAGES } from "./listing-state";

const MEMBER_ID = "00000000-0000-4000-8100-000000000019";
const OTHER_ID = "00000000-0000-4000-8100-000000000018";
const PHOTO_PATHS = [1, 2, 3].map(
  (n) => `${MEMBER_ID}/3f2b9c1e-8d4a-4e6f-9b2c-00000000000${n}.jpg`,
);
const DAY = 24 * 60 * 60 * 1000;

// A stand-in for Supabase as the signed-in member: their profile, Storage and the listings table.
// Every call is recorded in `calls`.
const db = vi.hoisted(() => ({
  signedIn: true,
  profile: null as object | null,
  profileError: null as { code: string; message: string } | null,
  signUploadError: null as object | null,
  insertError: null as { code: string; message: string } | null,
  calls: [] as unknown[][],
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        db.signedIn
          ? { data: { claims: { sub: MEMBER_ID, email: "marcus.lane@example.com" } }, error: null }
          : { data: null, error: null },
    },
    from: (table: string) => {
      const builder = {
        select: (columns: string) => {
          db.calls.push(["select", table, columns]);
          return builder;
        },
        eq: (column: string, value: unknown) => {
          db.calls.push(["eq", table, column, value]);
          return builder;
        },
        maybeSingle: async () => ({ data: db.profile, error: db.profileError }),
        insert: async (values: object) => {
          db.calls.push(["insert", table, values]);
          return { error: db.insertError };
        },
      };
      return builder;
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) => {
          db.calls.push(["signUpload", bucket, path]);
          return db.signUploadError
            ? { data: null, error: db.signUploadError }
            : { data: { path, signedUrl: `http://storage/upload/${path}?token=t` }, error: null };
        },
        remove: async (paths: string[]) => {
          db.calls.push(["remove", bucket, paths]);
          return { data: [], error: null };
        },
      }),
    },
  }),
}));

const { preparePhotoUploads, submitListing } = await import("./listing-actions");

const activeProfile = (phone: string | null = "(479) 555-0119") => ({
  level: "artist",
  expires_at: new Date(Date.now() + 75 * DAY).toISOString(),
  phone,
});

beforeEach(() => {
  Object.assign(db, {
    signedIn: true,
    profile: activeProfile(),
    profileError: null,
    signUploadError: null,
    insertError: null,
    calls: [],
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const callsOf = (kind: string) => db.calls.filter((call) => call[0] === kind);

const LISTING = {
  category: "gear",
  title: " Tweed-style 1x12 tube amp ",
  body: "Hand-wired.\r\nLocal pickup only.",
  price: "650",
  contactPref: "phone",
  photoPaths: [],
};

const jpeg = (size = 1000) => ({ size, type: "image/jpeg" });

describe("preparePhotoUploads", () => {
  it("gives an active member a one-time upload link for each photo, in their own folder", async () => {
    const result = await preparePhotoUploads([jpeg(), { size: 2_000_000, type: "image/png" }]);

    const signed = callsOf("signUpload");
    expect(signed.map(([, bucket]) => bucket)).toEqual(["listing-photos", "listing-photos"]);
    const [first, second] = signed.map(([, , path]) => path);
    expect(first).toMatch(new RegExp(`^${MEMBER_ID}/[0-9a-f-]{36}\\.jpg$`));
    expect(second).toMatch(new RegExp(`^${MEMBER_ID}/[0-9a-f-]{36}\\.png$`));
    expect(result).toEqual({
      status: "ready",
      uploads: [first, second].map((path) => ({
        path,
        uploadUrl: `http://storage/upload/${path}?token=t`,
      })),
    });
    // The membership comes from the member's own profile.
    expect(db.calls).toContainEqual(["eq", "profiles", "id", MEMBER_ID]);
  });

  it("refuses photos of the wrong type, too many or too big together before asking Storage", async () => {
    for (const [photos, message] of [
      [[jpeg(), { size: 1000, type: "image/gif" }], LISTING_MESSAGES.photoUnreadable],
      [[jpeg(), jpeg(), jpeg(), jpeg()], LISTING_MESSAGES.photosTooMany],
      [[jpeg(6 * 1024 * 1024), jpeg(5 * 1024 * 1024)], LISTING_MESSAGES.photosTooBig],
    ] as const) {
      expect(await preparePhotoUploads([...photos])).toEqual({ status: "error", message });
    }
    expect(callsOf("signUpload")).toEqual([]);
  });

  it("answers a request the form never sends without failing", async () => {
    for (const made of [null, {}, [null], "photo"]) {
      expect((await preparePhotoUploads(made as never)).status, JSON.stringify(made)).toBe("error");
    }
    expect(callsOf("signUpload")).toEqual([]);
  });

  it("refuses members whose membership has ended, and members who never paid", async () => {
    db.profile = { ...activeProfile(), expires_at: new Date(Date.now() - DAY).toISOString() };
    expect(await preparePhotoUploads([jpeg()])).toEqual({
      status: "error",
      message: LISTING_MESSAGES.renew,
    });
    db.profile = { level: null, expires_at: null, phone: null };
    expect(await preparePhotoUploads([jpeg()])).toEqual({
      status: "error",
      message: LISTING_MESSAGES.join,
    });
    expect(callsOf("signUpload")).toEqual([]);
  });

  it("sends a visitor to sign in", async () => {
    db.signedIn = false;
    await expect(preparePhotoUploads([jpeg()])).rejects.toThrow(
      "redirect /sign-in?next=%2Faccount%2Flistings%2Fnew",
    );
    expect(db.calls).toEqual([]);
  });

  it("says to try again when Storage or the profile can't be reached", async () => {
    db.signUploadError = { message: "new row violates row-level security policy" };
    expect(await preparePhotoUploads([jpeg()])).toEqual({
      status: "error",
      message: LISTING_MESSAGES.unavailable,
    });
    db.profileError = { code: "PGRST000", message: "down" };
    expect(await preparePhotoUploads([jpeg()])).toEqual({
      status: "error",
      message: LISTING_MESSAGES.unavailable,
    });
  });
});

describe("submitListing", () => {
  it("adds an active member's listing, tidied, for a moderator to review", async () => {
    const result = await submitListing(LISTING);

    expect(result).toEqual({ status: "submitted", title: "Tweed-style 1x12 tube amp" });
    // Only what the poster wrote: the database gives the poster, the pending status and the dates.
    expect(callsOf("insert")).toEqual([
      [
        "insert",
        "listings",
        {
          category: "gear",
          title: "Tweed-style 1x12 tube amp",
          body: "Hand-wired.\nLocal pickup only.",
          price: 650,
          contact_pref: "phone",
          photo_paths: [],
        },
      ],
    ]);
  });

  it.each([1, 3])("adds a listing with %i photo(s), in the poster's order", async (count) => {
    const photoPaths = PHOTO_PATHS.slice(0, count).reverse();
    const result = await submitListing({ ...LISTING, price: "", photoPaths });

    expect(result.status).toBe("submitted");
    expect(callsOf("insert")[0][2]).toMatchObject({ price: null, photo_paths: photoPaths });
    expect(callsOf("remove")).toEqual([]);
  });

  it("refuses members whose membership has ended, and members who never paid", async () => {
    db.profile = { ...activeProfile(), expires_at: new Date(Date.now() - DAY).toISOString() };
    expect(await submitListing(LISTING)).toEqual({
      status: "error",
      field: null,
      message: LISTING_MESSAGES.renew,
    });
    db.profile = null;
    expect(await submitListing(LISTING)).toEqual({
      status: "error",
      field: null,
      message: LISTING_MESSAGES.join,
    });
    expect(callsOf("insert")).toEqual([]);
  });

  it("names the field to fix and adds nothing", async () => {
    expect(await submitListing({ ...LISTING, title: "" })).toEqual({
      status: "error",
      field: "title",
      message: LISTING_MESSAGES.titleMissing,
    });
    expect(await submitListing({ ...LISTING, category: "lessons" })).toEqual({
      status: "error",
      field: "category",
      message: LISTING_MESSAGES.categoryMissing,
    });
    db.profile = activeProfile(null);
    expect(await submitListing(LISTING)).toEqual({
      status: "error",
      field: "contactPref",
      message: LISTING_MESSAGES.phoneMissing,
    });
    expect(callsOf("insert")).toEqual([]);
  });

  it("refuses photo paths the upload step didn't make for this member", async () => {
    for (const photoPaths of [
      [PHOTO_PATHS[0], `${OTHER_ID}/3f2b9c1e-8d4a-4e6f-9b2c-7a1d5e8f0c3b.jpg`],
      [...PHOTO_PATHS, `${MEMBER_ID}/3f2b9c1e-8d4a-4e6f-9b2c-000000000004.jpg`],
      PHOTO_PATHS[0],
      null,
    ]) {
      expect(await submitListing({ ...LISTING, photoPaths }), String(photoPaths)).toEqual({
        status: "error",
        field: null,
        message: LISTING_MESSAGES.unavailable,
      });
    }
    expect(callsOf("insert")).toEqual([]);
    expect(callsOf("remove")).toEqual([]);
  });

  it.each([
    ["42501", LISTING_MESSAGES.unavailable],
    // The database's answer when a photo never reached Storage.
    ["23503", LISTING_MESSAGES.photoNotUploaded],
  ])("removes every uploaded photo when the listing can't be added (%s)", async (code, message) => {
    db.insertError = { code, message: "refused" };
    expect(await submitListing({ ...LISTING, photoPaths: PHOTO_PATHS })).toEqual({
      status: "error",
      field: null,
      message,
    });
    expect(callsOf("remove")).toEqual([["remove", "listing-photos", PHOTO_PATHS]]);
  });

  it("sends a visitor to sign in", async () => {
    db.signedIn = false;
    await expect(submitListing(LISTING)).rejects.toThrow(
      "redirect /sign-in?next=%2Faccount%2Flistings%2Fnew",
    );
    expect(callsOf("insert")).toEqual([]);
  });

  it("says to try again when the profile can't be read", async () => {
    db.profileError = { code: "PGRST000", message: "down" };
    expect(await submitListing(LISTING)).toEqual({
      status: "error",
      field: null,
      message: LISTING_MESSAGES.unavailable,
    });
    expect(callsOf("insert")).toEqual([]);
  });
});
