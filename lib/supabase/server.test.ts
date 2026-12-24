// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FORWARDED_FOR_HEADER } from "./auth";

// A request with no session cookies, outside Next.js.
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const { createAuth, createClient } = await import("./server");

// The keys are made up; a fetch stand-in records what each client sends.
const PUBLISHABLE_KEY = "sb_publishable_made-up-for-unit-tests";
const SECRET_KEY = "sb_secret_made-up-for-unit-tests";
const VISITOR = "203.0.113.7";

let sent: { path: string; headers: Headers }[];

beforeEach(() => {
  sent = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE_KEY);
  vi.stubEnv("SUPABASE_SECRET_KEY", SECRET_KEY);
  vi.stubGlobal("Netlify", { context: { ip: VISITOR } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
      sent.push({ path: url.pathname, headers });
      return new Response("[]", { headers: { "content-type": "application/json" } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the request's Supabase clients", () => {
  it("reads data with the publishable key, even when the secret key is set", async () => {
    const supabase = await createClient();

    await supabase.from("events").select("id");

    expect(sent.map(({ path }) => path)).toEqual(["/rest/v1/events"]);
    expect(sent[0].headers.get("apikey")).toBe(PUBLISHABLE_KEY);
    expect(sent[0].headers.get("authorization")).toBe(`Bearer ${PUBLISHABLE_KEY}`);
    expect(sent[0].headers.has(FORWARDED_FOR_HEADER)).toBe(false);
  });

  it("calls Auth with the secret key and the visitor's address", async () => {
    const auth = await createAuth();

    await auth.signInWithOtp({ email: "casey.brooks@example.com" });

    expect(sent.map(({ path }) => path)).toEqual(["/auth/v1/otp"]);
    expect(sent[0].headers.get("apikey")).toBe(SECRET_KEY);
    expect(sent[0].headers.get(FORWARDED_FOR_HEADER)).toBe(VISITOR);
  });
});
