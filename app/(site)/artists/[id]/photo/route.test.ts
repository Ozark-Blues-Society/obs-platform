// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "00000000-0000-4000-8300-000000000001";
const NAME = "9b1e7c58-4f8e-4d7e-9a43-3f1c2b7a6d10";
const PATH = `00000000-0000-4000-8100-000000000018/${NAME}.jpg`;
const SMALL_PATH = PATH.replace(".jpg", "-small.jpg");
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
const SMALL_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 9]);

// Stand-ins for Supabase: the listing as the person asking reads it (null when they can't), and the
// photo and its small copy as the service role fetches them. Every call is recorded in `calls`.
const db = vi.hoisted(() => ({
  listing: null as { photo_path: string | null } | null,
  listingError: null as { code: string; message: string } | null,
  photo: null as Blob | null,
  small: null as Blob | null,
  calls: [] as unknown[][],
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (column: string, value: string) => ({
          maybeSingle: async () => {
            db.calls.push(["read", table, columns, column, value]);
            return { data: db.listing, error: db.listingError };
          },
        }),
      }),
    }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          db.calls.push(["download", bucket, path]);
          const data = path.endsWith("-small.jpg") ? db.small : db.photo;
          return { data, error: data ? null : { message: "Object not found" } };
        },
      }),
    },
  }),
}));

const { GET } = await import("./route");

const get = (id = ID, headers: Record<string, string> = {}, size = "") =>
  GET(new Request(`http://localhost/artists/${id}/photo?v=9b1e7c58${size}`, { headers }), {
    params: Promise.resolve({ id }),
  });
const getSmall = (headers = {}) => get(ID, headers, "&size=small");
const calls = () => db.calls.map(([what]) => what);

beforeEach(() => {
  Object.assign(db, {
    listing: { photo_path: PATH },
    listingError: null,
    photo: new Blob([BYTES]),
    small: new Blob([SMALL_BYTES]),
    calls: [],
  });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  return () => error.mockRestore();
});

describe("GET /artists/<id>/photo", () => {
  it("sends the photo of a listing the person asking can read", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
    expect(db.calls).toEqual([
      ["read", "artist_listings", "photo_path", "id", ID],
      ["download", "listing-photos", PATH],
    ]);
    // The browser asks again each time, so a hidden listing's photo goes with it.
    expect(response.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    // Nothing in the answer says whose listing it is.
    expect(JSON.stringify([...response.headers])).not.toContain("000000000018");
  });

  it.each([
    ["jpg", "image/jpeg"],
    ["png", "image/png"],
    ["webp", "image/webp"],
  ])("says a .%s is %s, whatever Storage calls it", async (ending, type) => {
    db.listing = { photo_path: PATH.replace("jpg", ending) };
    db.photo = new Blob([BYTES], { type: "text/html" });
    expect((await get()).headers.get("Content-Type")).toBe(type);
  });

  it.each([
    ["they can't read the listing: hidden, opted out, lapsed or not there", { listing: null }],
    ["the listing has no photo", { listing: { photo_path: null } }],
  ])("has nothing, and fetches nothing, when %s", async (_why, answers) => {
    Object.assign(db, answers);
    const response = await get();
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(calls()).toEqual(["read"]);
  });

  it("asks nothing about an address that can't be a listing's", async () => {
    expect((await get("night-owls")).status).toBe(404);
    expect(db.calls).toEqual([]);
  });

  it("has nothing when the photo is missing from Storage", async () => {
    db.photo = null;
    const response = await get();
    expect(response.status).toBe(404);
    expect(response.headers.get("ETag")).toBeNull();
  });

  it("tells a browser that has the photo to use its copy, once the listing allows it", async () => {
    const version = (await get()).headers.get("ETag");
    expect(version).toBe(`"${NAME}"`);
    db.calls = [];
    // A cache on the way may mark the version as weak, or send several.
    for (const known of [version!, `W/${version}`, `"other", ${version}`]) {
      const response = await get(ID, { "If-None-Match": known });
      expect(response.status, known).toBe(304);
      expect(response.headers.get("Cache-Control"), known).toBe("private, no-cache");
    }
    expect(calls()).toEqual(["read", "read", "read"]);

    // Hidden since: the copy isn't good any more.
    db.listing = null;
    expect((await get(ID, { "If-None-Match": version! })).status).toBe(404);
    // A new photo since: the browser gets it.
    db.listing = { photo_path: PATH.replace("9b1e7c58", "11111111") };
    expect((await get(ID, { "If-None-Match": version! })).status).toBe(200);
  });

  it("sends a thumbnail the photo's small copy, as a version of its own", async () => {
    // The small copy is always a JPEG, whatever the photo is.
    db.listing = { photo_path: PATH.replace("jpg", "webp") };
    const response = await getSmall();
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(SMALL_BYTES);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(db.calls.slice(1)).toEqual([["download", "listing-photos", SMALL_PATH]]);

    const version = response.headers.get("ETag")!;
    expect(version).toBe(`"${NAME}-small"`);
    expect((await getSmall({ "If-None-Match": version })).status).toBe(304);
    // A browser that has only the small copy still gets the photo, and the other way around.
    expect((await get(ID, { "If-None-Match": version })).status).toBe(200);
    expect((await getSmall({ "If-None-Match": `"${NAME}"` })).status).toBe(200);
  });

  it("sends a thumbnail the photo itself when it has no small copy", async () => {
    db.listing = { photo_path: PATH.replace("jpg", "png") };
    db.small = null;
    const response = await getSmall();
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(console.error).not.toHaveBeenCalled();
    db.photo = null;
    expect((await getSmall()).status).toBe(404);
  });

  it("sends nobody a small copy of a listing they can't read", async () => {
    db.listing = null;
    expect((await getSmall()).status).toBe(404);
    expect(calls()).toEqual(["read"]);
  });

  it("fails when the listing can't be read", async () => {
    db.listingError = { code: "08006", message: "connection failure" };
    await expect(get()).rejects.toThrow("08006 connection failure");
    expect(calls()).toEqual(["read"]);
  });
});
