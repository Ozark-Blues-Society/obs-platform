// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HIDE_LISTING_MESSAGES } from "./artist-listings-state";

const ADMIN_ID = "00000000-0000-4000-8100-000000000001";
const LISTING_ID = "00000000-0000-4000-8300-000000000001";

// A stand-in for Supabase: the caller is signed in as ADMIN_ID with `roles`, and the update answers
// with `updated` or `error`. Updates are recorded in `updates`.
const db = vi.hoisted(() => ({
  signedIn: true,
  roles: [] as string[],
  rolesError: null as { code: string; message: string } | null,
  updated: null as { act_name: string | null } | null,
  error: null as { code: string; message: string } | null,
  updates: [] as { table: string; values: { hidden_at: string | null }; id: unknown }[],
}));

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect to ${url}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        db.signedIn
          ? { data: { claims: { sub: ADMIN_ID, email: "avery.collins@example.com" } }, error: null }
          : { data: null, error: null },
    },
    from: (table: string) => ({
      select: () => ({
        eq: async () => ({ data: db.roles.map((role) => ({ role })), error: db.rolesError }),
      }),
      update: (values: { hidden_at: string | null }) => ({
        eq: (_column: string, id: unknown) => ({
          select: () => ({
            maybeSingle: async () => {
              db.updates.push({ table, values, id });
              return { data: db.error ? null : db.updated, error: db.error };
            },
          }),
        }),
      }),
    }),
  }),
}));

const { refresh } = await import("next/cache");
const { setListingHidden } = await import("./artist-listing-actions");

const press = (change: string | null) => {
  const form = new FormData();
  if (change !== null) form.set("change", change);
  return setListingHidden({ status: "idle" }, form);
};
const refused = (message: string) => ({ status: "error", message });

beforeEach(() => {
  Object.assign(db, {
    signedIn: true,
    roles: ["admin"],
    rolesError: null,
    updated: { act_name: "Night Owls" },
    error: null,
    updates: [],
  });
  vi.mocked(refresh).mockClear();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  return () => error.mockRestore();
});

describe("setListingHidden", () => {
  it("hides the listing, and shows the list afresh", async () => {
    expect(await press(`hide:${LISTING_ID}`)).toEqual({
      status: "done",
      message: "“Night Owls” is hidden. People don't see it in the Artist Directory any more.",
    });
    expect(db.updates).toEqual([
      {
        table: "artist_listings",
        values: { hidden_at: expect.stringMatching(/^\d{4}-.*Z$/) },
        id: LISTING_ID,
      },
    ]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("shows it again", async () => {
    expect(await press(`show:${LISTING_ID}`)).toEqual({
      status: "done",
      message: "“Night Owls” isn't hidden any more.",
    });
    expect(db.updates).toEqual([
      { table: "artist_listings", values: { hidden_at: null }, id: LISTING_ID },
    ]);
  });

  it("sends a visitor to sign in, and back to the screen", async () => {
    db.signedIn = false;
    await expect(press(`hide:${LISTING_ID}`)).rejects.toThrow(
      "redirect to /sign-in?next=%2Fadmin%2Fartists",
    );
    expect(db.updates).toEqual([]);
  });

  it.each([[[]], [["moderator", "editor", "membership_manager"]]])(
    "refuses someone with the roles %j, and changes nothing",
    async (roles) => {
      db.roles = roles;
      expect(await press(`hide:${LISTING_ID}`)).toEqual(refused(HIDE_LISTING_MESSAGES.notAdmin));
      expect(db.updates).toEqual([]);
    },
  );

  it.each([null, "", LISTING_ID, "hide:all", `drop:${LISTING_ID}`])(
    "changes nothing for a request the page can't send: %j",
    async (change) => {
      expect(await press(change)).toEqual(refused(HIDE_LISTING_MESSAGES.unavailable));
      expect(db.updates).toEqual([]);
    },
  );

  it("says so when the listing has gone since, and shows the list afresh", async () => {
    db.updated = null;
    expect(await press(`hide:${LISTING_ID}`)).toEqual(refused(HIDE_LISTING_MESSAGES.gone));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("says so when the database refuses, or their roles can't be read", async () => {
    db.error = { code: "42501", message: "only administrators can hide or show a listing" };
    expect(await press(`hide:${LISTING_ID}`)).toEqual(refused(HIDE_LISTING_MESSAGES.unavailable));
    db.rolesError = { code: "08006", message: "connection failure" };
    expect(await press(`hide:${LISTING_ID}`)).toEqual(refused(HIDE_LISTING_MESSAGES.unavailable));
    expect(db.updates).toHaveLength(1);
  });
});
