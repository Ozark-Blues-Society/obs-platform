// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listArtistListings } from "./artist-listings";
import { hideValue, parseHideValue } from "./artist-listings-state";

const id = (n: number) => `00000000-0000-4000-8300-00000000000${n}`;
const MEMBER = "00000000-0000-4000-8100-000000000018";
const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const db = vi.hoisted(() => ({
  rows: [] as object[],
  error: null as { code: string; message: string } | null,
  columns: "",
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: (columns: string) => {
        db.columns = columns;
        return { order: async () => ({ data: db.rows, error: db.error }) };
      },
    }),
  }),
}));

const ARTIST = {
  first_name: "Tasha",
  last_name: "Moore",
  email: "tasha.moore@example.com",
  level: "artist",
  expires_at: inDays(90),
  auto_renew: false,
};
const row = (n: number, actName: string | null, changes: object = {}) => ({
  id: id(n),
  profile_id: MEMBER,
  act_name: actName,
  photo_path: null,
  contact_email: "act@example.com",
  contact_phone: null,
  website: null,
  social_links: null,
  opted_out: false,
  hidden_at: null,
  profiles: ARTIST,
  ...changes,
});

beforeEach(() => {
  Object.assign(db, { rows: [], error: null, columns: "" });
});

describe("listArtistListings", () => {
  it("lists each act with whose it is and where it stands", async () => {
    db.rows = [
      row(1, "f In the directory"),
      row(2, "e Hidden", { hidden_at: "2026-12-30T08:00:00Z" }),
      row(3, "d Opted out", { opted_out: true }),
      row(4, "c Lapsed", { profiles: { ...ARTIST, expires_at: inDays(-1) } }),
      row(5, "b Now Individual", { profiles: { ...ARTIST, level: "individual" } }),
      row(6, "a With a photo", {
        photo_path: `${MEMBER}/9b1e7c58-4f8e-4d7e-9a43-3f1c2b7a6d10.jpg`,
      }),
      // Hidden comes first, or its button would offer to hide it again.
      row(7, "g Hidden and opted out", { hidden_at: "2026-12-30T08:00:00Z", opted_out: true }),
    ];
    const listings = await listArtistListings();
    expect(listings.map(({ actName, standing }) => [actName, standing])).toEqual([
      ["a With a photo", "public"],
      ["b Now Individual", "other-level"],
      ["c Lapsed", "ended"],
      ["d Opted out", "opted-out"],
      ["e Hidden", "hidden"],
      ["f In the directory", "public"],
      ["g Hidden and opted out", "hidden"],
    ]);
    expect(listings[0]).toEqual({
      id: id(6),
      actName: "a With a photo",
      photo: `/artists/${id(6)}/photo?v=9b1e7c58`,
      contactEmail: "act@example.com",
      contactPhone: null,
      website: null,
      socialLinks: [],
      standing: "public",
      member: { id: MEMBER, name: "Tasha Moore" },
    });
    // Of the two profiles a listing refers to, the artist's and not whoever hid it.
    expect(db.columns).toContain("profiles!artist_listings_profile_id_fkey(");
  });

  it("leaves out one with nothing in it: an artist can opt out before they fill it in", async () => {
    db.rows = [
      row(1, null, { contact_email: null, opted_out: true }),
      row(2, "No way to reach it", { contact_email: null }),
    ];
    expect(await listArtistListings()).toEqual([]);
  });

  it("fails when the listings can't be read, so the screen says so", async () => {
    db.error = { code: "08006", message: "connection failure" };
    await expect(listArtistListings()).rejects.toThrow("08006 connection failure");
  });
});

describe("a button's value", () => {
  it("comes back as the listing and what to do with it", () => {
    expect(parseHideValue(hideValue(id(1), true))).toEqual({ id: id(1), hide: true });
    expect(parseHideValue(hideValue(id(1), false))).toEqual({ id: id(1), hide: false });
  });

  it.each([
    null,
    "",
    id(1),
    `delete:${id(1)}`,
    "hide:",
    "hide:everything",
    `hide:${id(1)},${id(2)}`,
    new File([], "hide"),
  ])("is refused when the page didn't send it: %s", (value) => {
    expect(parseHideValue(value)).toBeNull();
  });
});
