// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/lib/members/access";

const server = vi.hoisted(() => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/server", () => server);

// The viewer comes from the session and the member's own profile row (lib/members/viewer.ts).
const viewer = vi.hoisted(() => ({ getViewer: vi.fn<() => Promise<Viewer>>() }));
vi.mock("@/lib/members/viewer", () => viewer);

const { GET } = await import("./route");

describe("GET /api/membership/status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("answers the signed-in member's own level and end date, and nothing else", async () => {
    viewer.getViewer.mockResolvedValue({
      kind: "member",
      userId: "00000000-0000-4000-8100-000000000001",
      level: "artist",
      expiresAt: "2027-11-29T18:00:00+00:00",
    });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      level: "artist",
      expiresAt: "2027-11-29T18:00:00+00:00",
    });
    expect(server.connection).toHaveBeenCalled();
  });

  it("answers a member who never paid with no membership", async () => {
    viewer.getViewer.mockResolvedValue({
      kind: "member",
      userId: "00000000-0000-4000-8100-000000000002",
      level: null,
      expiresAt: null,
    });
    expect(await (await GET()).json()).toEqual({ level: null, expiresAt: null });
  });

  it("refuses visitors", async () => {
    viewer.getViewer.mockResolvedValue({ kind: "visitor" });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Sign in to check your membership." });
  });

  it("answers 503 when the profile can't be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    viewer.getViewer.mockRejectedValue(new Error("Reading the member's profile failed: 500"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
