// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listArtists } from "./directory";
import { artistPhotoPath } from "./directory-state";

const ID = "00000000-0000-4000-8300-000000000001";
const MEMBER = "00000000-0000-4000-8100-000000000018";
const PHOTO = `${MEMBER}/9b1e7c58-4f8e-4d7e-9a43-3f1c2b7a6d10.jpg`;

const db = vi.hoisted(() => ({
  rows: [] as object[],
  error: null as { code: string; message: string } | null,
  calls: [] as unknown[][],
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("The directory is read as a visitor, never as the person asking.");
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, key: string, options: object) => {
    db.calls.push(["client", key, options]);
    const builder = {
      select: (columns: string) => (db.calls.push(["select", columns]), builder),
      order: async () => ({ data: db.rows, error: db.error }),
    };
    return { from: (table: string) => (db.calls.push(["from", table]), builder) };
  },
}));

const row = (actName: string, changes: object = {}) => ({
  id: ID,
  act_name: actName,
  photo_path: null,
  contact_email: null,
  contact_phone: null,
  website: null,
  social_links: null,
  ...changes,
});

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  Object.assign(db, { rows: [], error: null, calls: [] });
  return () => vi.unstubAllEnvs();
});

describe("listArtists", () => {
  it("reads as a visitor, and asks for nothing that says whose listing it is", async () => {
    await listArtists();
    expect(db.calls).toEqual([
      [
        "client",
        "sb_publishable_test",
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
      ],
      ["from", "artist_listings"],
      ["select", "id, act_name, photo_path, contact_email, contact_phone, website, social_links"],
    ]);
  });

  it("gives what the artist wrote, with the photo at the site's own address", async () => {
    db.rows = [
      row("Night Owls", {
        photo_path: PHOTO,
        contact_email: "night.owls@example.com",
        social_links: "https://social.example.org/a\nhttps://video.example.org/b",
      }),
    ];
    const artists = await listArtists();
    expect(artists).toEqual([
      {
        id: ID,
        actName: "Night Owls",
        photo: `/artists/${ID}/photo?v=9b1e7c58`,
        contactEmail: "night.owls@example.com",
        contactPhone: null,
        website: null,
        socialLinks: ["https://social.example.org/a", "https://video.example.org/b"],
      },
    ]);
    // The photo's place in Storage names the member's account, so it stays on the server.
    expect(JSON.stringify(artists)).not.toContain(MEMBER);
  });

  it("puts the acts in the order people look them up in, whatever their capitals", async () => {
    db.rows = ["the Zydeco Two", "Étude Blue", "Band 10", "Band 9", "alligator Jo", "Fox"].map(
      (name) => row(name),
    );
    expect((await listArtists()).map(({ actName }) => actName)).toEqual([
      "alligator Jo",
      "Band 9",
      "Band 10",
      "Étude Blue",
      "Fox",
      "the Zydeco Two",
    ]);
  });

  it("fails when the listings can't be read, so the page says so", async () => {
    db.error = { code: "08006", message: "connection failure" };
    await expect(listArtists()).rejects.toThrow("08006 connection failure");
  });
});

describe("artistPhotoPath", () => {
  it("changes with the photo, and never says whose it is", () => {
    const path = artistPhotoPath(ID, PHOTO);
    expect(path).not.toContain(MEMBER);
    expect(artistPhotoPath(ID, PHOTO.replace("9b1e7c58", "11111111"))).not.toBe(path);
  });
});
