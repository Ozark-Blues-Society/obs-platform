// @vitest-environment node
import { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionAuth, FORWARDED_FOR_HEADER, visitorAddress } from "./auth";
import { updateSession } from "./proxy";

// Real Supabase clients against a stand-in for Supabase's API (a fetch stand-in), so the tests see
// the requests exactly as they would leave the server. The keys are made up.
const SUPABASE_URL = "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = "sb_publishable_made-up-for-unit-tests";
const SECRET_KEY = "sb_secret_made-up-for-unit-tests";
const CONFIG = { url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY };
const VISITOR = "203.0.113.7";
const COOKIE = "sb-127-auth-token";
const EMAIL = "casey.brooks@example.com";

type Sent = { method: string; path: string; headers: Headers };
let sent: Sent[];

const nowSeconds = () => Math.floor(Date.now() / 1000);
const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (exp: number) =>
  `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({ sub: "member-1", role: "authenticated", exp })}.c2ln`;
const user = {
  id: "member-1",
  aud: "authenticated",
  email: EMAIL,
  app_metadata: {},
  user_metadata: {},
};
const session = (exp: number, refreshToken: string) => ({
  access_token: token(exp),
  refresh_token: refreshToken,
  token_type: "bearer",
  expires_in: 3600,
  expires_at: exp,
  user,
});

/** Answers the way Supabase Auth does, for the calls these tests make. */
function answer(path: string): Response {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  switch (path) {
    case "/auth/v1/otp":
      return json({});
    case "/auth/v1/token?grant_type=password":
    case "/auth/v1/token?grant_type=refresh_token":
      return json(session(nowSeconds() + 3600, "new-refresh-token"));
    case "/auth/v1/user":
      return json(user);
    default:
      return json({ message: `not in the stand-in: ${path}` }, 404);
  }
}

/** A cookie jar for a client: what it reads, and what it writes. */
function jar(initial: Record<string, string> = {}) {
  const cookies = new Map(Object.entries(initial));
  const written: { name: string; value: string; options: Record<string, unknown> }[] = [];
  return {
    written,
    methods: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: (list: { name: string; value: string; options: Record<string, unknown> }[]) => {
        for (const cookie of list) {
          written.push(cookie);
          cookies.set(cookie.name, cookie.value);
        }
      },
    },
  };
}

/** On Netlify, the function or edge function serving a request finds its context here. */
function onNetlify(ip: unknown) {
  vi.stubGlobal("Netlify", { context: { ip } });
}

beforeEach(() => {
  sent = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE_KEY);
  vi.stubEnv("SUPABASE_SECRET_KEY", SECRET_KEY);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push({
        method: init?.method ?? "GET",
        path: url.pathname + url.search,
        headers: new Headers(init?.headers),
      });
      return answer(url.pathname + url.search);
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("visitorAddress", () => {
  it("is the address Netlify gives the function or edge function serving the request", () => {
    onNetlify(VISITOR);
    expect(visitorAddress()).toBe(VISITOR);
    onNetlify("2001:db8::7");
    expect(visitorAddress()).toBe("2001:db8::7");
  });

  it("is null off Netlify, outside a request, and for anything that isn't an address", () => {
    expect(visitorAddress()).toBeNull();
    vi.stubGlobal("Netlify", { context: null });
    expect(visitorAddress()).toBeNull();
    for (const ip of ["", 42, "not an address", `${VISITOR}\r\nx-injected: 1`, `${VISITOR}, ::1`]) {
      onNetlify(ip);
      expect(visitorAddress()).toBeNull();
    }
  });
});

describe("createSessionAuth", () => {
  it("asks for a sign-in link with the secret key and the visitor's address", async () => {
    onNetlify(VISITOR);
    const auth = createSessionAuth(CONFIG, jar().methods);

    await auth.signInWithOtp({ email: EMAIL, options: { shouldCreateUser: false } });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "POST", path: "/auth/v1/otp" });
    expect(sent[0].headers.get("apikey")).toBe(SECRET_KEY);
    expect(sent[0].headers.get(FORWARDED_FOR_HEADER)).toBe(VISITOR);
  });

  it("signs in with a password the same way, and keeps the session in HttpOnly cookies", async () => {
    onNetlify(VISITOR);
    const cookies = jar();
    const auth = createSessionAuth(CONFIG, cookies.methods);

    const { error } = await auth.signInWithPassword({ email: EMAIL, password: "obs-local-dev" });

    expect(error).toBeNull();
    expect(sent.map(({ path }) => path)).toEqual(["/auth/v1/token?grant_type=password"]);
    expect(sent[0].headers.get("apikey")).toBe(SECRET_KEY);
    expect(sent[0].headers.get(FORWARDED_FOR_HEADER)).toBe(VISITOR);
    expect(cookies.written.map(({ name }) => name)).toEqual([COOKIE]);
    expect(cookies.written[0].options).toMatchObject({ httpOnly: true });
  });

  it("sends no address when Netlify gives none (locally, in CI)", async () => {
    const auth = createSessionAuth(CONFIG, jar().methods);

    await auth.signInWithOtp({ email: EMAIL, options: { shouldCreateUser: false } });

    expect(sent[0].headers.get("apikey")).toBe(SECRET_KEY);
    expect(sent[0].headers.has(FORWARDED_FOR_HEADER)).toBe(false);
  });

  it("uses the publishable key without an address when there's no secret key, and says so once", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onNetlify(VISITOR);

    for (let i = 0; i < 2; i++) {
      await createSessionAuth(CONFIG, jar().methods).signInWithOtp({ email: EMAIL });
    }

    for (const request of sent) {
      expect(request.headers.get("apikey")).toBe(PUBLISHABLE_KEY);
      expect(request.headers.has(FORWARDED_FOR_HEADER)).toBe(false);
    }
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).not.toContain(PUBLISHABLE_KEY);
  });

  it("hands out Auth and nothing else, so the secret key can't reach a data request", () => {
    const auth = createSessionAuth(CONFIG, jar().methods);

    expect(auth).not.toBeInstanceOf(SupabaseClient);
    for (const dataApi of ["from", "rpc", "schema", "functions", "channel", "rest", "realtime"]) {
      expect(auth).not.toHaveProperty(dataApi);
    }
    // Auth's own `storage` is where it keeps the session (the cookies), not Supabase Storage.
    expect(auth).not.toHaveProperty("storage.from");
    expect(auth.getClaims).toBeTypeOf("function");
  });
});

describe("the proxy's session refresh", () => {
  const expiredSession = () =>
    `base64-${base64url(session(nowSeconds() - 60, "old-refresh-token"))}`;

  function request(headers: Record<string, string> = {}) {
    return new NextRequest(new URL("/account", "http://localhost:3000"), {
      headers: { cookie: `${COOKIE}=${expiredSession()}`, ...headers },
    });
  }

  it("refreshes with the secret key and the visitor's address, and hands the session on", async () => {
    onNetlify(VISITOR);

    const response = await updateSession(request());

    expect(response.headers.get("x-middleware-next")).toBe("1");
    const refresh = sent.find(({ path }) => path === "/auth/v1/token?grant_type=refresh_token");
    expect(refresh?.headers.get("apikey")).toBe(SECRET_KEY);
    expect(refresh?.headers.get(FORWARDED_FOR_HEADER)).toBe(VISITOR);
    // Only Auth was asked (the refresh, then the new token's check): no data request.
    expect(sent.every(({ path }) => path.startsWith("/auth/v1/"))).toBe(true);
    const stored = response.cookies.get(COOKIE)?.value ?? "";
    expect(
      JSON.parse(Buffer.from(stored.replace(/^base64-/, ""), "base64url").toString()),
    ).toMatchObject({ refresh_token: "new-refresh-token" });
  });

  it("never takes the address from a request header the visitor could send", async () => {
    await updateSession(
      request({
        "x-forwarded-for": "198.51.100.1",
        "x-nf-client-connection-ip": "198.51.100.2",
        "x-real-ip": "198.51.100.3",
      }),
    );

    expect(sent.length).toBeGreaterThan(0);
    for (const { headers } of sent) {
      expect(headers.has(FORWARDED_FOR_HEADER)).toBe(false);
    }
  });
});
