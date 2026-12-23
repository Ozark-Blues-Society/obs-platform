// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

const server = vi.hoisted(() => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/server", () => server);

const { GET } = await import("./route");

// Every variable the route reads, set to a value the site accepts. Each one that can holds
// "zzmarker", so a value, or any piece of one with the marker in it, shows up in a search of the
// answer.
const SET = {
  NEXT_PUBLIC_SUPABASE_URL: "https://zzmarker-supabase.example.org",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_zzmarkerPublishable",
  SUPABASE_SECRET_KEY: "sb_secret_zzmarkerSecret",
  NEXT_PUBLIC_SANITY_PROJECT_ID: "zzmarkerproject",
  SANITY_API_READ_TOKEN: "zzmarker-sanity-read-token",
  SANITY_API_WRITE_TOKEN: "zzmarker-sanity-write-token",
  EMAIL_FROM: "noreply@mail.zzmarker.example.org",
  RESEND_API_KEY: "re_zzmarkerResendKey",
  ZEFFY_API_KEY: "zzmarker-zeffy-api-key",
  ZEFFY_WEBHOOK_SECRET: "whsec_zzmarkerWebhookSecret",
  MAILERLITE_API_KEY: "zzmarker-mailerlite-api-key",
  // What next.config.ts writes into a build that lets search engines in (lib/env/server.ts
  // buildInfo()). Two of them are fixed words, so only the address can hold the marker.
  DEPLOY_CONTEXT: "production",
  SITE_ORIGIN: "https://zzmarker-site.example.org",
  SEARCH_ENGINES_ALLOWED: "true",
};
type Variable = keyof typeof SET;
const VARIABLES = Object.keys(SET) as Variable[];

const ALL_TRUE = {
  resend: true,
  emailFrom: true,
  supabase: true,
  supabaseSecretKey: true,
  sanity: true,
  sanityReadToken: true,
  sanityWriteToken: true,
  zeffy: true,
  zeffyWebhookSecret: true,
  mailerlite: true,
  searchEngines: true,
};
const ALL_FALSE = Object.fromEntries(Object.keys(ALL_TRUE).map((key) => [key, false]));

/** Sets the given variables and leaves every other one the route reads unset (empty). */
function setOnly(values: Partial<Record<Variable, string>>): void {
  for (const variable of VARIABLES) vi.stubEnv(variable, values[variable] ?? "");
}

async function health(): Promise<{ response: Response; text: string; body: unknown }> {
  const response = await GET();
  const text = await response.text();
  return { response, text, body: JSON.parse(text) };
}

describe("GET /api/health", () => {
  let logged: MockInstance[];

  beforeEach(() => {
    vi.clearAllMocks();
    setOnly({});
    logged = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method),
    );
  });

  afterEach(() => {
    // The route logs nothing, so no value can reach a log either.
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("answers false for everything while nothing is set", async () => {
    const { response, body } = await health();
    expect(response.status).toBe(200);
    expect(body).toEqual(ALL_FALSE);
  });

  it("answers true for every service whose variables are set", async () => {
    setOnly(SET);
    const { response, body } = await health();
    expect(response.status).toBe(200);
    expect(body).toEqual(ALL_TRUE);
  });

  it("never shows a value, a piece of one or its length: only true or false", async () => {
    setOnly(SET);
    const { response, text, body } = await health();
    expect(text).not.toContain("zzmarker");
    // "true" is the switch's value and an answer; every other value would be a leak.
    for (const value of Object.values(SET)) {
      if (value !== "true") expect(text).not.toContain(value);
    }
    // The keys, quotes, colons, commas, braces and true or false: no digit, so no length either.
    expect(text).toMatch(/^\{("[A-Za-z]+":(true|false),)*"[A-Za-z]+":(true|false)\}$/);
    expect(Object.values(body as object).every((value) => typeof value === "boolean")).toBe(true);
    for (const [name, value] of response.headers) {
      expect(`${name}: ${value}`).not.toContain("zzmarker");
    }
  });

  it("answers the same whatever the values are, short or long", async () => {
    setOnly(SET);
    const first = (await health()).text;
    setOnly(
      Object.fromEntries(
        VARIABLES.map((variable) => [variable, lengthened(variable, SET[variable])]),
      ),
    );
    expect((await health()).text).toBe(first);
  });

  it("names the same services, each true or false, whichever one variable is set", async () => {
    for (const variable of VARIABLES) {
      setOnly({ [variable]: SET[variable] });
      const { text, body } = await health();
      expect(Object.keys(body as object), variable).toEqual(Object.keys(ALL_TRUE));
      expect(text, variable).not.toContain("zzmarker");
    }
  });

  it("is never stored: it reads the settings on each request, and no cache keeps the answer", async () => {
    const { response } = await health();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
    // connection() keeps Cache Components from building the answer once, at build time.
    expect(server.connection).toHaveBeenCalledTimes(1);

    expect(((await health()).body as { resend: boolean }).resend).toBe(false);
    setOnly({ RESEND_API_KEY: SET.RESEND_API_KEY });
    expect(((await health()).body as { resend: boolean }).resend).toBe(true);
  });

  describe("emailFrom", () => {
    it.each([
      ["Resend's test sender", "onboarding@resend.dev"],
      ["Resend's test sender in capitals, with spaces", "  Onboarding@Resend.DEV "],
      ["any other address at resend.dev", "delivered@resend.dev"],
      ["an address with a name, which the site refuses", "OBS <noreply@mail.example.org>"],
      ["blank", "   "],
    ])("is false for %s", async (_, value) => {
      setOnly({ EMAIL_FROM: value, RESEND_API_KEY: SET.RESEND_API_KEY });
      const { text, body } = await health();
      expect(body).toEqual({ ...ALL_FALSE, resend: true });
      if (value.trim()) expect(text).not.toContain(value.trim());
    });

    it("is true for the Society's own address, with or without the Resend key", async () => {
      setOnly({ EMAIL_FROM: "noreply@mail.example.org" });
      expect((await health()).body).toEqual({ ...ALL_FALSE, emailFrom: true });
      setOnly({ EMAIL_FROM: "noreply@mail.example.org", RESEND_API_KEY: SET.RESEND_API_KEY });
      expect((await health()).body).toEqual({ ...ALL_FALSE, emailFrom: true, resend: true });
    });
  });

  it("answers false, and still answers, for a value the site refuses", async () => {
    // Each of these stops a build (lib/env/schema.ts), so a deploy shouldn't have one; the route
    // still answers, with false for what it can't use and the rest as they are.
    const cases: [Partial<Record<Variable, string>>, Partial<typeof ALL_TRUE>][] = [
      // Half of the Supabase pair.
      [{ NEXT_PUBLIC_SUPABASE_URL: SET.NEXT_PUBLIC_SUPABASE_URL }, {}],
      [{ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: SET.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY }, {}],
      // Not an address; a secret key where every browser would get it; keys swapped.
      [
        {
          NEXT_PUBLIC_SUPABASE_URL: "zzmarker not an address",
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: SET.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        },
        {},
      ],
      [
        {
          NEXT_PUBLIC_SUPABASE_URL: SET.NEXT_PUBLIC_SUPABASE_URL,
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_zzmarkerInTheWrongPlace",
        },
        {},
      ],
      [{ SUPABASE_SECRET_KEY: "sb_publishable_zzmarkerInTheWrongPlace" }, {}],
      // The placeholder, or no project ID at all.
      [{ NEXT_PUBLIC_SANITY_PROJECT_ID: "placeholder" }, {}],
      [{ NEXT_PUBLIC_SANITY_PROJECT_ID: "zzmarker Not A Project" }, {}],
      // Zeffy's two secrets swapped.
      [{ ZEFFY_API_KEY: "whsec_zzmarkerInTheWrongPlace" }, {}],
      [{ ZEFFY_WEBHOOK_SECRET: "zzmarker-not-a-signing-secret" }, {}],
      // Search engines are let in only by all three: the switch, SITE_URL and production.
      [{ DEPLOY_CONTEXT: "production", SITE_ORIGIN: SET.SITE_ORIGIN }, {}],
      [{ DEPLOY_CONTEXT: "production", SEARCH_ENGINES_ALLOWED: "true" }, {}],
      [
        {
          DEPLOY_CONTEXT: "branch-deploy",
          SITE_ORIGIN: SET.SITE_ORIGIN,
          SEARCH_ENGINES_ALLOWED: "true",
        },
        {},
      ],
      // One bad value doesn't change the others.
      [
        { ...SET, ZEFFY_WEBHOOK_SECRET: "zzmarker-not-a-signing-secret" },
        { ...ALL_TRUE, zeffyWebhookSecret: false },
      ],
    ];
    for (const [values, expected] of cases) {
      setOnly(values);
      const { response, text, body } = await health();
      expect(response.status).toBe(200);
      expect(body, JSON.stringify(Object.keys(values))).toEqual({ ...ALL_FALSE, ...expected });
      expect(text).not.toContain("zzmarker");
    }
  });

  it("checks each service's variables, and only those", async () => {
    const services: [Partial<Record<Variable, string>>, keyof typeof ALL_TRUE][] = [
      [{ RESEND_API_KEY: SET.RESEND_API_KEY }, "resend"],
      [
        {
          NEXT_PUBLIC_SUPABASE_URL: SET.NEXT_PUBLIC_SUPABASE_URL,
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: SET.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        },
        "supabase",
      ],
      [{ SUPABASE_SECRET_KEY: SET.SUPABASE_SECRET_KEY }, "supabaseSecretKey"],
      [{ NEXT_PUBLIC_SANITY_PROJECT_ID: SET.NEXT_PUBLIC_SANITY_PROJECT_ID }, "sanity"],
      [{ SANITY_API_READ_TOKEN: SET.SANITY_API_READ_TOKEN }, "sanityReadToken"],
      [{ SANITY_API_WRITE_TOKEN: SET.SANITY_API_WRITE_TOKEN }, "sanityWriteToken"],
      [{ ZEFFY_API_KEY: SET.ZEFFY_API_KEY }, "zeffy"],
      [{ ZEFFY_WEBHOOK_SECRET: SET.ZEFFY_WEBHOOK_SECRET }, "zeffyWebhookSecret"],
      [{ MAILERLITE_API_KEY: SET.MAILERLITE_API_KEY }, "mailerlite"],
      [
        {
          DEPLOY_CONTEXT: SET.DEPLOY_CONTEXT,
          SITE_ORIGIN: SET.SITE_ORIGIN,
          SEARCH_ENGINES_ALLOWED: SET.SEARCH_ENGINES_ALLOWED,
        },
        "searchEngines",
      ],
    ];
    for (const [values, service] of services) {
      setOnly(values);
      expect((await health()).body, service).toEqual({ ...ALL_FALSE, [service]: true });
    }
  });
});

/** The same kind of value, many times longer, that the site still accepts. */
function lengthened(variable: Variable, value: string): string {
  const more = "zzmarker".repeat(12);
  switch (variable) {
    case "NEXT_PUBLIC_SUPABASE_URL":
      // A name in an address has parts of up to 63 characters.
      return `https://${"zzmarker".repeat(6)}.${"zzmarker".repeat(6)}.example.org`;
    case "NEXT_PUBLIC_SANITY_PROJECT_ID":
      // Project IDs stop at 32 characters.
      return "zzmarker".repeat(4);
    case "EMAIL_FROM":
      return `noreply@${more}.example.org`;
    case "DEPLOY_CONTEXT":
    case "SEARCH_ENGINES_ALLOWED":
      // Fixed words: no longer value means the same.
      return value;
    default:
      return value + more;
  }
}
