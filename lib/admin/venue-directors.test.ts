// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkedVenue } from "@/sanity/content/venues";

const NOW = new Date("2026-12-21T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

const db = vi.hoisted(() => ({
  rows: [] as object[],
  error: null as { code: string; message: string } | null,
  columns: "",
}));
const sanity = vi.hoisted(() => ({ venues: {} as Record<string, LinkedVenue> }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      select: async (columns: string) => {
        db.columns = `${table}: ${columns}`;
        return { data: db.rows, error: db.error };
      },
    }),
  }),
}));
vi.mock("@/sanity/content/venues", () => ({
  lookUpVenues: vi.fn(
    async (ids: string[]) =>
      new Map(ids.map((id) => [id, sanity.venues[id] ?? { id, status: "deleted", name: null }])),
  ),
}));

const { lookUpVenues } = await import("@/sanity/content/venues");
const { listVenueDirectors } = await import("./venue-directors");

type Profile = {
  first_name: string | null;
  last_name: string | null;
  email: string;
  level: string | null;
  expires_at: string | null;
};
const GRACE: Profile = {
  first_name: "Grace",
  last_name: "Holloway",
  email: "grace.holloway@example.com",
  level: "business",
  expires_at: at(190 * DAY),
};
const ELAINE: Profile = {
  first_name: "Elaine",
  last_name: "Foster",
  email: "elaine.foster@example.com",
  level: "sponsor",
  expires_at: at(DAY),
};
const NAMELESS: Profile = {
  first_name: null,
  last_name: null,
  email: "anon@example.com",
  level: "individual",
  expires_at: at(DAY),
};
const ids = { grace: "id-grace", elaine: "id-elaine", nameless: "id-nameless" };
const link = (profileId: string, venueId: string, profiles: Profile | null) => ({
  profile_id: profileId,
  venue_id: venueId,
  profiles,
});

beforeEach(() => {
  db.error = null;
  sanity.venues = {
    "venue-riverside": {
      id: "venue-riverside",
      status: "published",
      name: "The Riverside Tap",
      slug: "riverside-tap",
    },
    "venue-attic": { id: "venue-attic", status: "published", name: "Attic Room", slug: null },
    "venue-mill": { id: "venue-mill", status: "unpublished", name: "Old Mill Music Hall" },
  };
  db.rows = [
    link(ids.grace, "venue-riverside", GRACE),
    link(ids.nameless, "venue-attic", NAMELESS),
    link(ids.grace, "venue-gone", GRACE),
    link(ids.elaine, "venue-mill", ELAINE),
    link(ids.grace, "venue-attic", GRACE),
    link(ids.elaine, "venue-attic", ELAINE),
  ];
});

describe("listVenueDirectors", () => {
  it("lists each director once, by last name, with their venues by name and deleted ones last", async () => {
    const directors = await listVenueDirectors(NOW);

    expect(directors).toEqual([
      {
        id: ids.elaine,
        name: "Elaine Foster",
        email: ELAINE.email,
        canDirect: true,
        venues: [
          { id: "venue-attic", name: "Attic Room", published: true },
          { id: "venue-mill", name: "Old Mill Music Hall", published: false },
        ],
      },
      {
        id: ids.grace,
        name: "Grace Holloway",
        email: GRACE.email,
        canDirect: true,
        venues: [
          { id: "venue-attic", name: "Attic Room", published: true },
          { id: "venue-riverside", name: "The Riverside Tap", published: true },
          { id: "venue-gone", name: null, published: false },
        ],
      },
      // No name sorts last, under the address.
      {
        id: ids.nameless,
        name: NAMELESS.email,
        email: NAMELESS.email,
        canDirect: false,
        venues: [{ id: "venue-attic", name: "Attic Room", published: true }],
      },
    ]);
    // The director's profile, not that of whoever added the link: the table refers to profiles
    // twice.
    expect(db.columns).toBe(
      "venue_directors: profile_id, venue_id, " +
        "profiles!venue_directors_profile_id_fkey(first_name, last_name, email, level, expires_at)",
    );
    expect(lookUpVenues).toHaveBeenCalledOnce();
  });

  it.each([
    ["has lapsed", { expires_at: at(-DAY) }],
    ["is at the Band level", { level: "band" }],
    ["was never paid for", { level: null, expires_at: null }],
  ])("says a director whose membership %s can't act on their link", async (_case, change) => {
    db.rows = [link(ids.grace, "venue-riverside", { ...GRACE, ...change })];

    expect(await listVenueDirectors(NOW)).toMatchObject([{ id: ids.grace, canDirect: false }]);
  });

  it("lists no one when there are no links", async () => {
    db.rows = [];

    expect(await listVenueDirectors(NOW)).toEqual([]);
  });

  it("throws when the links can't be read", async () => {
    db.error = { code: "57014", message: "canceling statement due to statement timeout" };

    await expect(listVenueDirectors(NOW)).rejects.toThrow("Listing venue directors failed: 57014");
  });
});
