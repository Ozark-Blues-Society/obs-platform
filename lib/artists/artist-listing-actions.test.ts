// @vitest-environment node
import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { MembershipStanding } from "@/lib/members/membership";
import { ARTIST_LISTING_MESSAGES, type MyArtistListing } from "./artist-listing-state";

const MEMBER_ID = "00000000-0000-4000-8100-000000000003";
const OLD_PHOTO = `${MEMBER_ID}/00000000-0000-4000-8900-000000000001.jpg`;
/** The photo's small copy, beside it. */
const smallOf = (path: unknown) => String(path).replace(/\.jpg$/, "-small.jpg");

type Answer = { data: unknown; error: { code: string; message: string } | null };

// A stand-in for Supabase as the signed-in member: every write to the listing and its photos is
// recorded, and answers what the test queued. `membership` and `listing` are what reading gives.
const db = vi.hoisted(() => ({
  membership: null as unknown,
  listing: null as unknown,
  updates: [] as unknown[],
  inserts: [] as unknown[],
  uploadError: null as { message: string } | null,
  smallUploadError: null as { message: string } | null,
  calls: [] as { op: string; [detail: string]: unknown }[],
}));
const refresh = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({ refresh }));
vi.mock("@/lib/auth/user", () => ({ requireUser: async () => ({ id: MEMBER_ID }) }));
vi.mock("./my-artist-listing", () => ({
  ARTIST_PHOTO_BUCKET: "listing-photos",
  getMyMembership: async (id: string) => {
    expect(id).toBe(MEMBER_ID);
    return db.membership;
  },
  getMyArtistListing: async (id: string) => {
    expect(id).toBe(MEMBER_ID);
    return db.listing;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      expect(table).toBe("artist_listings");
      const answer = (queue: unknown[]) => {
        if (queue.length === 0) throw new Error("the test queued no answer for this write");
        return queue.shift();
      };
      return {
        update: (columns: object) => ({
          eq: (column: string, value: unknown) => ({
            select: () => ({
              maybeSingle: async () => {
                db.calls.push({ op: "update", columns, [column]: value });
                return answer(db.updates);
              },
            }),
          }),
        }),
        insert: (columns: object) => ({
          select: () => ({
            single: async () => {
              db.calls.push({ op: "insert", columns });
              return answer(db.inserts);
            },
          }),
        }),
      };
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array, options: object) => {
          db.calls.push({ op: "upload", bucket, path, size: bytes.length, options });
          return { data: null, error: db.uploadError };
        },
        remove: async (paths: string[]) => {
          db.calls.push({ op: "remove", bucket, paths });
          return { data: null, error: null };
        },
      }),
    },
  }),
}));

// The site itself, with the service role: it only ever adds a photo's small copy.
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array, options: object) => {
          db.calls.push({ op: "upload small", bucket, path, size: bytes.length, options });
          return { data: null, error: db.smallUploadError };
        },
      }),
    },
  }),
}));

const { saveArtistListing, setArtistOptOut } = await import("./artist-listing-actions");

const ACTIVE: MembershipStanding = {
  kind: "active",
  level: "artist",
  expiresAt: "2027-12-30T06:00:00Z",
  autoRenew: false,
  endsSoon: false,
};
const LISTING: MyArtistListing = {
  actName: "The Mavis Crane Band",
  photoPath: OLD_PHOTO,
  contactEmail: "booking@maviscrane.example",
  contactPhone: null,
  website: null,
  socialLinks: [],
  optedOut: false,
  hidden: false,
};

const saved = (changes: object = {}): Answer => ({
  data: { opted_out: false, hidden_at: null, ...changes },
  error: null,
});
const refused: Answer = { data: null, error: { code: "42501", message: "refused" } };

const jpeg = (size = 200) =>
  new File([new Uint8Array([0xff, 0xd8, 0xff, ...Array<number>(size - 3).fill(0)])], "photo.jpg");

function form(changes: Record<string, string | File> = {}) {
  const data = new FormData();
  const values = {
    actName: "The Mavis Crane Band",
    contactEmail: "",
    contactPhone: "",
    website: "maviscrane.example",
    socialLinks: "",
    ...changes,
  };
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

/** The columns the last write to the listing sent. */
const written = () =>
  db.calls.filter(({ op }) => op === "update" || op === "insert").at(-1)?.columns as Record<
    string,
    unknown
  >;
const ops = () => db.calls.map(({ op }) => op);

let consoleError: MockInstance;

beforeEach(() => {
  Object.assign(db, {
    membership: ACTIVE,
    listing: LISTING,
    updates: [saved()],
    inserts: [],
    uploadError: null,
    smallUploadError: null,
    calls: [],
  });
  refresh.mockClear();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  return () => consoleError.mockRestore();
});

describe("saveArtistListing", () => {
  it("saves what the artist wrote as them, and keeps the photo they had", async () => {
    const result = await saveArtistListing(form({ socialLinks: "instagram.com/maviscrane" }));
    expect(result).toEqual({
      status: "saved",
      message: "Saved. Your listing is in the Artist Directory, where anyone can see it.",
    });
    expect(db.calls).toEqual([
      {
        op: "update",
        profile_id: MEMBER_ID,
        columns: {
          act_name: "The Mavis Crane Band",
          contact_email: null,
          contact_phone: null,
          website: "https://maviscrane.example/",
          social_links: "https://instagram.com/maviscrane",
        },
      },
    ]);
    // Not the photo: another tab may have just replaced it, and its old one is gone.
    expect(written()).not.toHaveProperty("photo_path");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("adds a first listing, and changes one another tab added meanwhile", async () => {
    db.listing = null;
    db.updates = [{ data: null, error: null }, saved()];
    db.inserts = [{ data: null, error: { code: "23505", message: "duplicate" } }];
    expect((await saveArtistListing(form())).status).toBe("saved");
    expect(ops()).toEqual(["update", "insert", "update"]);
    // Whose it is comes from the database, never from the request.
    expect(written()).not.toHaveProperty("profile_id");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("stores a new photo in the artist's own folder, by its real type, and removes the old one", async () => {
    const result = await saveArtistListing(form({ photo: jpeg(), removePhoto: "on" }));
    expect(result.status).toBe("saved");
    const upload = db.calls[0];
    expect(upload).toMatchObject({
      op: "upload",
      bucket: "listing-photos",
      size: 200,
      options: { contentType: "image/jpeg" },
    });
    expect(upload.path).toMatch(new RegExp(`^${MEMBER_ID}/[0-9a-f-]{36}\\.jpg$`));
    expect(written().photo_path).toBe(upload.path);
    expect(db.calls.at(-1)).toEqual({
      op: "remove",
      bucket: "listing-photos",
      paths: [OLD_PHOTO, smallOf(OLD_PHOTO)],
    });
  });

  it("keeps the photo's small copy beside it", async () => {
    const result = await saveArtistListing(form({ photo: jpeg(), smallPhoto: jpeg(50) }));
    expect(result.status).toBe("saved");
    expect(ops()).toEqual(["upload", "upload small", "update", "remove"]);
    const [photo, small] = db.calls;
    expect(small).toEqual({
      op: "upload small",
      bucket: "listing-photos",
      path: smallOf(photo.path),
      size: 50,
      options: { contentType: "image/jpeg" },
    });
    expect(written().photo_path).toBe(photo.path);
  });

  it.each([
    ["that isn't a JPEG", new File(["<svg onload=alert(1)>"], "small.jpg"), null, []],
    ["that's too big for one", jpeg(100 * 1024 + 1), null, []],
    ["that can't be stored", jpeg(50), { message: "bucket unavailable" }, ["upload small"]],
  ])("saves the photo without a small copy %s", async (_why, smallPhoto, error, tried) => {
    db.smallUploadError = error;
    expect((await saveArtistListing(form({ photo: jpeg(), smallPhoto }))).status).toBe("saved");
    expect(ops()).toEqual(["upload", ...tried, "update", "remove"]);
    expect(written().photo_path).toBe(db.calls[0].path);
  });

  it("takes the photo off when the artist asks", async () => {
    expect((await saveArtistListing(form({ removePhoto: "on" }))).status).toBe("saved");
    expect(written().photo_path).toBeNull();
    expect(db.calls.at(-1)).toEqual({
      op: "remove",
      bucket: "listing-photos",
      paths: [OLD_PHOTO, smallOf(OLD_PHOTO)],
    });
  });

  it("removes a new photo, and keeps the old one, when the listing can't be saved", async () => {
    db.updates = [refused];
    const result = await saveArtistListing(form({ photo: jpeg() }));
    expect(result).toEqual({
      status: "error",
      field: null,
      message: ARTIST_LISTING_MESSAGES.unavailable,
    });
    const upload = db.calls[0];
    expect(db.calls.at(-1)).toEqual({
      op: "remove",
      bucket: "listing-photos",
      paths: [upload.path, smallOf(upload.path)],
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("writes nothing when the photo can't be stored", async () => {
    db.uploadError = { message: "bucket unavailable" };
    const result = await saveArtistListing(form({ photo: jpeg() }));
    expect(result).toMatchObject({ status: "error", field: null });
    expect(ops()).toEqual(["upload"]);
  });

  it("turns away a file that isn't a photo, and one that's too big", async () => {
    const text = new File(["<svg onload=alert(1)>"], "photo.jpg", { type: "image/jpeg" });
    expect(await saveArtistListing(form({ photo: text }))).toEqual({
      status: "error",
      field: "photo",
      message: ARTIST_LISTING_MESSAGES.photoUnreadable,
    });
    const huge = await saveArtistListing(form({ photo: jpeg(5 * 1024 * 1024) }));
    expect(huge).toMatchObject({ field: "photo", message: ARTIST_LISTING_MESSAGES.photoTooBig });
    expect(db.calls).toEqual([]);
  });

  it("checks the form again, whatever the browser sent", async () => {
    expect(await saveArtistListing(form({ website: "javascript:alert(1)" }))).toEqual({
      status: "error",
      field: "website",
      message: ARTIST_LISTING_MESSAGES.websiteInvalid,
    });
    expect(db.calls).toEqual([]);
  });

  it.each<[string, MembershipStanding]>([
    ["never paid", { kind: "none" }],
    [
      "lapsed",
      { kind: "lapsed", level: "artist", expiresAt: "2026-12-01T06:00:00Z", autoRenew: false },
    ],
    ["at another level", { ...ACTIVE, level: "sponsor" }],
  ])("saves nothing for a member who is %s", async (_who, membership) => {
    db.membership = membership;
    expect(await saveArtistListing(form())).toEqual({
      status: "error",
      field: null,
      message: ARTIST_LISTING_MESSAGES.notArtist,
    });
    expect(db.calls).toEqual([]);
  });

  it("says the listing isn't public while the artist has opted out, or it's hidden", async () => {
    db.updates = [saved({ opted_out: true }), saved({ hidden_at: "2026-12-30T05:00:00Z" })];
    expect(await saveArtistListing(form())).toMatchObject({
      message: expect.stringMatching(/opted out/),
    });
    expect(await saveArtistListing(form())).toMatchObject({
      message: expect.stringMatching(/administrator has hidden/),
    });
  });
});

describe("setArtistOptOut", () => {
  it("changes the opt-out and nothing else", async () => {
    expect(await setArtistOptOut({ optedOut: true })).toEqual({ status: "saved" });
    expect(db.calls).toEqual([
      { op: "update", profile_id: MEMBER_ID, columns: { opted_out: true } },
    ]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("keeps a choice made before there's a listing", async () => {
    db.updates = [{ data: null, error: null }];
    db.inserts = [saved({ opted_out: true })];
    expect(await setArtistOptOut({ optedOut: true })).toEqual({ status: "saved" });
    expect(db.calls.at(-1)).toEqual({ op: "insert", columns: { opted_out: true } });
  });

  it("doesn't need an active membership", async () => {
    db.membership = { kind: "none" };
    expect(await setArtistOptOut({ optedOut: true })).toEqual({ status: "saved" });
  });

  it("turns away anything but yes or no, and says when it didn't work", async () => {
    expect(await setArtistOptOut({ optedOut: "true" })).toMatchObject({ status: "error" });
    expect(db.calls).toEqual([]);
    db.updates = [refused];
    expect(await setArtistOptOut({ optedOut: false })).toEqual({
      status: "error",
      message: ARTIST_LISTING_MESSAGES.unavailable,
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});
