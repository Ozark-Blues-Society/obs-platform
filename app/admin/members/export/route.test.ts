// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRow } from "@/lib/admin/members-state";

const YEAR = 365 * 24 * 60 * 60 * 1000;
const inAYear = () => new Date(Date.now() + YEAR).toISOString();

const row = (changes: Partial<MemberRow>): MemberRow => ({
  id: "00000000-0000-4000-8100-000000000001",
  firstName: "Marcus",
  lastName: "Lane",
  email: "marcus.lane@example.com",
  phone: null,
  level: "artist",
  expiresAt: inAYear(),
  autoRenew: false,
  joinedAt: null,
  ...changes,
});

// Stand-ins for the session, the role check and the profiles read as the staff member.
const state = vi.hoisted(() => ({
  user: null as { id: string; email: string | null } | null,
  staff: false,
  rolesError: null as Error | null,
  members: [] as MemberRow[],
  listError: null as Error | null,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("@/lib/auth/user", () => ({ getCurrentUser: async () => state.user }));
vi.mock("@/lib/admin/members", () => ({
  seesMemberList: async () => {
    if (state.rolesError) throw state.rolesError;
    return state.staff;
  },
  listMembers: async () => {
    if (state.listError) throw state.listError;
    return state.members;
  },
}));

const { GET } = await import("./route");

const get = (query = "") =>
  GET(new NextRequest(`http://localhost:3000/admin/members/export${query}`));

beforeEach(() => {
  state.user = { id: "00000000-0000-4000-8100-000000000002", email: "jordan.ellis@example.com" };
  state.staff = true;
  state.rolesError = null;
  state.members = [];
  state.listError = null;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /admin/members/export", () => {
  it("sends a visitor to sign in, then back to the list with the same filters", async () => {
    state.user = null;
    const response = await get("?q=lane&status=active");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `/sign-in?next=${encodeURIComponent("/admin/members?q=lane&status=active")}`,
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("refuses a member without the Administrator or Membership Manager role", async () => {
    state.staff = false;
    state.members = [row({})];
    const response = await get();
    expect(response.status).toBe(403);
    const body = await response.text();
    expect(body).toMatch(/Only administrators and membership managers/);
    expect(body).not.toContain("marcus");
  });

  it("answers 503, with nothing about members, when the roles or profiles can't be read", async () => {
    state.rolesError = new Error("roles down");
    expect((await get()).status).toBe(503);
    state.rolesError = null;
    state.listError = new Error("profiles down");
    const response = await get();
    expect(response.status).toBe(503);
    expect(await response.text()).toMatch(/can't be exported right now/);
  });

  it("downloads the members the list's filters let through, as a CSV file nothing caches", async () => {
    state.members = [
      row({ id: "1", firstName: "Marcus", level: "artist" }),
      row({ id: "2", firstName: "Ruth", lastName: "Abbott", email: "ruth@example.com" }),
      row({ id: "3", firstName: "Casey", level: "individual" }),
      row({ id: "4", firstName: "Terry", expiresAt: new Date(Date.now() - YEAR).toISOString() }),
    ];
    const response = await get("?level=artist&status=active");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="obs-members-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const csv = await response.text();
    const names = csv
      .trim()
      .split("\r\n")
      .slice(1)
      .map((line) => line.split(",")[0]);
    expect(names).toEqual(['"Marcus"', '"Ruth"']);
    expect(console.info).toHaveBeenCalledWith(
      "Member list exported by profile 00000000-0000-4000-8100-000000000002: 2 members",
    );
  });
});
