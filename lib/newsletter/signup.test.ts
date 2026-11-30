// @vitest-environment node
// The blog's newsletter signup against a stand-in for MailerLite's API (lib/mailerlite/fake-api.ts),
// which takes the place of fetch, and stand-ins for the request's headers and for Supabase with the
// service role, which records each signup for the daily limits: nothing reaches MailerLite.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_API_KEY, fakeMailerLite, type FakeMailerLite } from "@/lib/mailerlite/fake-api";
import { SIGNUP_MESSAGES, type SignupState } from "./signup-state";

type Failure = { code: string; message: string } | null;

const { db, env } = vi.hoisted(() => ({
  env: { MAILERLITE_API_KEY: undefined as string | undefined },
  db: {
    headers: {} as Record<string, string>,
    /** What record_newsletter_signup answers: a new row's id. */
    recorded: 7 as number | null,
    recordError: null as Failure,
    deleteError: null as Failure,
    /** Every call to Supabase. */
    calls: [] as unknown[][],
  },
}));
vi.mock("@/lib/env/server", () => ({ serverEnv: () => ({ ...env }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(db.headers) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: object) => {
      db.calls.push(["rpc", name, args]);
      return { data: db.recordError ? null : db.recorded, error: db.recordError };
    },
    from: (table: string) => ({
      delete: () => ({
        eq: async (column: string, value: unknown) => {
          db.calls.push(["delete", table, column, value]);
          return { data: null, error: db.deleteError };
        },
      }),
    }),
  }),
}));

const { newsletterSignupAction, signUpForNewsletter } = await import("./signup");

const ADDRESS = "ada.quinn@example.com";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/** Signs up, from a page that appeared a minute ago unless a test says otherwise. */
const signUp = (fields: Record<string, string>, shownAt = Date.now() - 60_000) =>
  signUpForNewsletter(shownAt, form(fields));
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const recorded = () => db.calls.filter((call) => call[0] === "rpc");
const UNAVAILABLE: SignupState = {
  status: "error",
  field: null,
  message: SIGNUP_MESSAGES.unavailable,
  email: ADDRESS,
};

let api: FakeMailerLite;

beforeEach(() => {
  api = fakeMailerLite({ doubleOptIn: true });
  vi.stubGlobal("fetch", api.fetch);
  env.MAILERLITE_API_KEY = FAKE_API_KEY;
  db.headers = { "x-nf-client-connection-ip": "203.0.113.7" };
  db.recorded = 7;
  db.recordError = null;
  db.deleteError = null;
  db.calls = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("signUpForNewsletter", () => {
  it("adds the address to the Newsletter group, and MailerLite asks it to confirm", async () => {
    const state = await signUp({ email: " Ada.Quinn@Example.com " });

    expect(state).toEqual({ status: "done" });
    expect(api.membersOf("Newsletter")).toEqual([ADDRESS]);
    expect(api.confirmationEmails).toEqual([ADDRESS]);
  });

  it("first records the signup for the daily limits, by hashes of the email and network addresses", async () => {
    await signUp({ email: "Ada.Quinn@Example.com" });

    expect(db.calls).toEqual([
      [
        "rpc",
        "record_newsletter_signup",
        {
          p_email_hash: sha256(ADDRESS),
          p_ip_hash: sha256("203.0.113.7"),
          p_email_limit: 1,
          p_ip_limit: 5,
          p_daily_limit: 100,
        },
      ],
    ]);
  });

  it("counts no network address it can't trust, rather than putting every signup in one", async () => {
    db.headers = { "x-forwarded-for": "198.51.100.1" };
    await signUp({ email: ADDRESS });
    await signUp({ email: "bo.reyes@example.com" });

    const hashes = recorded().map((call) => (call[2] as { p_ip_hash: string }).p_ip_hash);
    expect(hashes).toHaveLength(2);
    expect(hashes[0]).not.toBe(hashes[1]);
    expect(hashes).not.toContain(sha256("198.51.100.1"));
  });

  it("counts an IPv6 visitor by their /64, since they can take any address in it", async () => {
    const addresses = [
      "2001:db8:1:2::7",
      "2001:DB8:1:2:A:B:C:D",
      "2001:db8:1:3::7",
      "::ffff:203.0.113.7",
      "203.0.113.7",
    ];
    for (const [i, address] of addresses.entries()) {
      db.headers = { "x-nf-client-connection-ip": address };
      await signUp({ email: `reader${i}@example.com` });
    }

    const hashes = recorded().map((call) => (call[2] as { p_ip_hash: string }).p_ip_hash);
    expect(hashes).toEqual([
      sha256("2001:db8:1:2::/64"),
      sha256("2001:db8:1:2::/64"),
      sha256("2001:db8:1:3::/64"),
      sha256("203.0.113.7"),
      sha256("203.0.113.7"),
    ]);
  });

  it.each([
    ["", SIGNUP_MESSAGES.emailMissing],
    ["ada.quinn", SIGNUP_MESSAGES.emailInvalid],
    ["ada quinn@example.com", SIGNUP_MESSAGES.emailInvalid],
  ])("says what's wrong with %j, and records and sends nothing", async (email, message) => {
    expect(await signUp({ email })).toEqual({
      status: "error",
      field: "email",
      message,
      email: email.trim().toLowerCase(),
    });
    expect(db.calls).toEqual([]);
    expect(api.requests).toEqual([]);
  });

  it("tells a bot that filled the trap field it's done, and records and sends nothing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    expect(await signUp({ email: "bot@example.com", website: "https://spam.example" })).toEqual({
      status: "done",
    });

    expect(db.calls).toEqual([]);
    expect(api.requests).toEqual([]);
    expect(info).toHaveBeenCalledOnce();
    expect(JSON.stringify(info.mock.calls)).not.toContain("bot@");
  });

  it("tells whatever answers within seconds of the page appearing it's done, and records and sends nothing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    expect(await signUp({ email: ADDRESS }, Date.now() - 1_000)).toEqual({ status: "done" });

    expect(db.calls).toEqual([]);
    expect(api.requests).toEqual([]);
    expect(info).toHaveBeenCalledOnce();
    expect(JSON.stringify(info.mock.calls)).not.toContain("ada.quinn");
  });

  it.each([
    ["the email address's", "OB301", "info", "its email address has reached its limit of 1 a day"],
    [
      "the network address's",
      "OB302",
      "info",
      "its network address has reached its limit of 5 a day",
    ],
    ["the site's", "OB303", "warn", "the site has reached its limit of 100 a day"],
  ] as const)(
    "past %s daily limit, says it's done all the same, sends MailerLite nothing, and logs the limit, not the address",
    async (_limit, code, level, logged) => {
      db.recordError = { code, message: "has had its signups today" };
      const log = vi.spyOn(console, level).mockImplementation(() => {});

      expect(await signUp({ email: ADDRESS })).toEqual({ status: "done" });

      expect(api.requests).toEqual([]);
      expect(log).toHaveBeenCalledOnce();
      expect(String(log.mock.calls[0][0])).toContain(logged);
      expect(JSON.stringify(log.mock.calls)).not.toContain("ada.quinn");
      expect(JSON.stringify(log.mock.calls)).not.toContain(sha256(ADDRESS));
    },
  );

  it("says the same to someone who unsubscribed, changes nothing, keeps the signup on the day's count, and logs no address", async () => {
    api.addSubscriber(ADDRESS, "unsubscribed");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    expect(await signUp({ email: ADDRESS })).toEqual({ status: "done" });

    expect(api.subscriber(ADDRESS)?.status).toBe("unsubscribed");
    expect(api.membersOf("Newsletter")).toEqual([]);
    expect(db.calls.map((call) => call[0])).toEqual(["rpc"]);
    expect(info).toHaveBeenCalledOnce();
    expect(JSON.stringify(info.mock.calls)).not.toContain("ada.quinn");
  });

  it("says it couldn't when MailerLite fails, takes the signup back off the day's count, and logs no address", async () => {
    api.fail((r) => r.method === "POST" && r.path === "subscribers", 500);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await signUp({ email: ADDRESS })).toEqual(UNAVAILABLE);

    expect(db.calls).toEqual([
      ["rpc", "record_newsletter_signup", expect.any(Object)],
      ["delete", "newsletter_signups", "id", 7],
    ]);
    expect(error).toHaveBeenCalledOnce();
    expect(JSON.stringify(error.mock.calls)).not.toContain("ada.quinn");
  });

  it("still says it couldn't when taking the signup back fails too, and logs both", async () => {
    api.fail((r) => r.method === "POST" && r.path === "subscribers", 500);
    db.deleteError = { code: "08006", message: "connection failure" };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await signUp({ email: ADDRESS })).toEqual(UNAVAILABLE);

    expect(error).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[0]).toEqual([
      "Taking back a failed newsletter signup failed:",
      "08006",
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toContain("ada.quinn");
  });

  it("says it couldn't, and sends MailerLite nothing, when the signup can't be recorded", async () => {
    db.recordError = { code: "PGRST202", message: "Could not find the function" };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await signUp({ email: ADDRESS })).toEqual(UNAVAILABLE);

    expect(api.requests).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
    expect(String(error.mock.calls[0][1])).toContain("PGRST202");
    expect(JSON.stringify(error.mock.calls)).not.toContain("ada.quinn");
  });

  it("says it couldn't, and records and sends nothing, while MailerLite isn't connected", async () => {
    env.MAILERLITE_API_KEY = undefined;

    expect(await signUp({ email: ADDRESS })).toEqual(UNAVAILABLE);

    expect(db.calls).toEqual([]);
    expect(api.requests).toEqual([]);
  });
});

describe("newsletterSignupAction", () => {
  it("seals in the moment the page was made", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T18:00:00Z"), toFake: ["Date"] });
    vi.spyOn(console, "info").mockImplementation(() => {});
    const action = newsletterSignupAction();

    vi.setSystemTime(new Date("2026-12-01T18:00:01Z"));
    expect(await action({ status: "idle" }, form({ email: ADDRESS }))).toEqual({ status: "done" });
    expect(db.calls).toEqual([]);
    expect(api.requests).toEqual([]);

    vi.setSystemTime(new Date("2026-12-01T18:00:04Z"));
    expect(await action({ status: "idle" }, form({ email: ADDRESS }))).toEqual({ status: "done" });
    expect(recorded()).toHaveLength(1);
    expect(api.membersOf("Newsletter")).toEqual([ADDRESS]);
  });
});
