// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "00000000-0000-4000-8300-000000000001";
const NAME = "9b1e7c58-4f8e-4d7e-9a43-3f1c2b7a6d10";
const PATH = `00000000-0000-4000-8100-000000000018/${NAME}.jpg`;
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

// Stand-ins for Supabase: the listing as the person asking reads it (null when they can't), and the
// photo as the service role fetches it. Every call is recorded in `calls`.
const db = vi.hoisted(() => ({
  listing: null as { photo_path: string | null } | null,
  listingError: null as { code: string; message: string } | null,
  photo: null as Blob | null,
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
          return db.photo
            ? { data: db.photo, error: null }
            : { data: null, error: { message: "Object not found" } };
        },
      }),
    },
  }),
}));

const { GET } = await import("./route");

const get = (id = ID, headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/artists/${id}/photo?v=9b1e7c58`, { headers }), {
    params: Promise.resolve({ id }),
  });
const calls = () => db.calls.map(([what]) => what);

beforeEach(() => {
  Object.assign(db, {
    listing: { photo_path: PATH },
    listingError: null,
    photo: new Blob([BYTES]),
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

  it("fails when the listing can't be read", async () => {
    db.listingError = { code: "08006", message: "connection failure" };
    await expect(get()).rejects.toThrow("08006 connection failure");
    expect(calls()).toEqual(["read"]);
  });
});
