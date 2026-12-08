// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutgoingEmail } from "@/lib/email/send";
import { VOLUNTEER_MESSAGES, type VolunteerValues } from "./signup-state";

const COORDINATOR = "coordinator@example.org";
const PAGE = "/about-and-volunteer";
const OFFERED = [
  "Door / merch table at shows",
  "Blues in the Schools",
  "Festival setup & teardown",
];
const VOLUNTEER = {
  name: "Jo Ames",
  email: "Jo.Ames@example.com",
  note: "Free on Thursdays.",
};
/** The visitor's address, as Netlify gives it (an IPv4 address counts as its own network). */
const NETWORK = "203.0.113.7";

// Stand-ins for Site settings' address, Supabase with the service role, the request's headers and
// the email sender. Every call is recorded in `calls`.
const { db } = vi.hoisted(() => ({
  db: {
    /** The coordinator's address in Site settings, null for none, or an error reading it. */
    coordinator: null as string | null | Error,
    /** What record_volunteer_signup answers: a new row's id. */
    recorded: 51 as number | null,
    recordError: null as { code: string; message: string } | null,
    sendError: null as Error | null,
    headers: {} as Record<string, string>,
    calls: [] as unknown[][],
  },
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers(db.headers) }));
vi.mock("@/sanity/content/volunteer-coordinator", () => ({
  loadVolunteerCoordinator: async () => {
    db.calls.push(["coordinator"]);
    if (db.coordinator instanceof Error) throw db.coordinator;
    return db.coordinator;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: object) => {
      db.calls.push(["admin", "rpc", name, args]);
      return { data: db.recordError ? null : db.recorded, error: db.recordError };
    },
    from: (table: string) => ({
      delete: () => ({
        eq: async (column: string, value: unknown) => {
          db.calls.push(["admin", table, "delete", column, value]);
          return { error: null };
        },
      }),
    }),
  }),
}));
vi.mock("@/lib/email/send", () => ({
  getEmailSender: () => async (email: OutgoingEmail) => {
    db.calls.push(["send", email]);
    if (db.sendError) throw db.sendError;
    return { id: "email-1" };
  },
}));

const { sendVolunteerSignup, volunteerSignupAction } = await import("./signup");

/** When the page appeared: a minute ago, unless a test says otherwise. */
const A_MINUTE_AGO = () => Date.now() - 60_000;

function form(
  values: Partial<Omit<VolunteerValues, "helpWith"> & { website: string }> = {},
  helpWith: string[] = [OFFERED[0], OFFERED[2]],
): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ ...VOLUNTEER, ...values })) data.set(name, value);
  for (const option of helpWith) data.append("helpWith", option);
  return data;
}

const send = (data = form(), shownAt = A_MINUTE_AGO()) =>
  sendVolunteerSignup(OFFERED, PAGE, shownAt, data);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const sent = () =>
  db.calls.filter((call) => call[0] === "send").map((call) => call[1] as OutgoingEmail);
const recorded = () => db.calls.filter((call) => call[1] === "rpc");
const logged = () =>
  [console.error, console.info].flatMap((log) => vi.mocked(log).mock.calls.flat()).join(" ");
/** Logs never hold the coordinator's address, anything the volunteer typed or their network. */
function expectNoVisitorDataInLogs() {
  const secrets = [COORDINATOR, VOLUNTEER.email, VOLUNTEER.email.toLowerCase()];
  for (const secret of [...secrets, VOLUNTEER.name, VOLUNTEER.note, NETWORK]) {
    expect(logged()).not.toContain(secret);
  }
}

beforeEach(() => {
  process.env.SITE_URL = "https://obs.example.org";
  db.coordinator = COORDINATOR;
  db.recorded = 51;
  db.recordError = null;
  db.sendError = null;
  db.headers = { "x-nf-client-connection-ip": NETWORK };
  db.calls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sendVolunteerSignup", () => {
  it("emails the sign-up to the coordinator, who replies to the volunteer", async () => {
    const result = await send(
      form({ name: "  Jo   Ames ", note: "  Free on Thursdays.\r\nI have a truck.  " }),
    );

    expect(result).toEqual({
      status: "sent",
      message:
        "Thanks for signing up! Our volunteer coordinator will be in touch at Jo.Ames@example.com.",
    });
    expect(JSON.stringify(result)).not.toContain(COORDINATOR);
    expect(sent()).toHaveLength(1);
    const [email] = sent();
    expect(email.to).toBe(COORDINATOR);
    expect(email.replyTo).toBe("Jo.Ames@example.com");
    expect(email.subject).toBe("Volunteer sign-up: Jo Ames");
    expect(email.text).toMatch(
      /Can help with +Door \/ merch table at shows, Festival setup & teardown\n/,
    );
    expect(email.text).toContain("Free on Thursdays.\n\nI have a truck.");
    expect(email.text).toContain("volunteer form on https://obs.example.org/about-and-volunteer");
    expect(email.idempotencyKey).toMatch(/^volunteer_signup\/[0-9a-f]{64}$/);
  });

  it("records the sign-up by hashes of the volunteer's addresses, under the day's limits", async () => {
    await send();

    expect(recorded()).toEqual([
      [
        "admin",
        "rpc",
        "record_volunteer_signup",
        {
          p_email_hash: sha256("jo.ames@example.com"),
          p_ip_hash: sha256(NETWORK),
          p_email_limit: 2,
          p_ip_limit: 10,
          p_daily_limit: 30,
        },
      ],
    ]);
  });

  it("counts no network address it can't trust, rather than putting every volunteer in one", async () => {
    db.headers = { "x-forwarded-for": "198.51.100.1" };
    await send();
    await send();

    const hashes = recorded().map((call) => (call[3] as { p_ip_hash: string }).p_ip_hash);
    expect(hashes[0]).not.toBe(hashes[1]);
    expect(hashes).not.toContain(sha256("198.51.100.1"));
  });

  it("sends only the ways to help the page offered, each once, in the page's order", async () => {
    await send(
      form({}, [
        "Festival setup & teardown",
        "Run the bar",
        OFFERED[0],
        "Festival setup & teardown",
      ]),
    );

    expect(sent()[0].text).toMatch(
      /Can help with +Door \/ merch table at shows, Festival setup & teardown\n/,
    );
    expect(sent()[0].text).not.toContain("Run the bar");
  });

  it("sends a sign-up with nothing ticked and no note", async () => {
    expect(await send(form({ note: "" }, []))).toMatchObject({ status: "sent" });
    expect(sent()[0].text).toMatch(/Can help with +Nothing ticked\n/);
  });

  it("pretends to send what fills in the hidden field, and sends nothing", async () => {
    const result = await send(form({ website: "https://spam.example" }));

    expect(result).toMatchObject({ status: "sent" });
    expect(db.calls).toEqual([]);
    expect(logged()).toContain("hidden field");
    expect(logged()).not.toContain("spam.example");
    expectNoVisitorDataInLogs();
  });

  it("asks a volunteer who answers within seconds of the page appearing to send again", async () => {
    expect(await send(form(), Date.now() - 1_000)).toEqual({
      status: "error",
      field: null,
      message: VOLUNTEER_MESSAGES.tooQuick,
      values: { ...VOLUNTEER, helpWith: [OFFERED[0], OFFERED[2]] },
    });
    expect(db.calls).toEqual([]);
  });

  it("checks each field, in order, keeping what was typed and ticked", async () => {
    expect(await send(form({ name: " ", email: "jo" }))).toMatchObject({
      field: "name",
      message: VOLUNTEER_MESSAGES.nameMissing,
    });
    expect(await send(form({ email: "jo.ames" }))).toMatchObject({
      field: "email",
      message: VOLUNTEER_MESSAGES.emailInvalid,
      values: { ...VOLUNTEER, email: "jo.ames", helpWith: [OFFERED[0], OFFERED[2]] },
    });
    expect(await send(form({ note: "x".repeat(1001) }))).toMatchObject({
      field: "note",
      message: VOLUNTEER_MESSAGES.noteTooLong,
    });
    expect(db.calls).toEqual([]);
  });

  it("sends nothing, and says so, while Site settings has no coordinator's address", async () => {
    db.coordinator = null;
    expect(await send()).toEqual({
      status: "error",
      field: null,
      message: VOLUNTEER_MESSAGES.unavailable,
      values: { ...VOLUNTEER, helpWith: [OFFERED[0], OFFERED[2]] },
    });
    expect(recorded()).toEqual([]);
    expect(sent()).toEqual([]);
    expect(logged()).toContain("Site settings has no volunteer coordinator's address");
    expectNoVisitorDataInLogs();
  });

  it("sends nothing when Site settings can't be read", async () => {
    db.coordinator = new Error("Sanity didn't answer in 3 s");
    expect(await send()).toMatchObject({ message: VOLUNTEER_MESSAGES.unavailable });
    expect(recorded()).toEqual([]);
    expect(sent()).toEqual([]);
    expect(logged()).toContain("Sanity didn't answer in 3 s");
    expectNoVisitorDataInLogs();
  });

  it.each([
    ["OB501", VOLUNTEER_MESSAGES.addressLimit],
    ["OB502", VOLUNTEER_MESSAGES.networkLimit],
    ["OB503", VOLUNTEER_MESSAGES.siteLimit],
  ])("sends nothing when the database refuses with %s, and says why", async (code, message) => {
    db.recordError = { code, message: "refused" };
    expect(await send()).toEqual({
      status: "error",
      field: null,
      message,
      values: { ...VOLUNTEER, helpWith: [OFFERED[0], OFFERED[2]] },
    });
    expect(sent()).toEqual([]);
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
    expect(logged()).toContain("limit of");
    expectNoVisitorDataInLogs();
  });

  it("sends nothing when the database fails in another way", async () => {
    db.recordError = { code: "57014", message: "canceling statement due to statement timeout" };
    expect(await send()).toMatchObject({ message: VOLUNTEER_MESSAGES.unavailable });
    expect(sent()).toEqual([]);
    expect(logged()).toContain("57014");
    expectNoVisitorDataInLogs();
  });

  it("takes the sign-up back off the day's counts when the email doesn't go", async () => {
    db.sendError = new Error("Mailpit didn't take the email (HTTP 500)");
    expect(await send()).toMatchObject({
      status: "error",
      field: null,
      message: VOLUNTEER_MESSAGES.unavailable,
    });
    expect(db.calls).toContainEqual(["admin", "volunteer_signups", "delete", "id", 51]);
    expect(logged()).toContain("HTTP 500");
    expectNoVisitorDataInLogs();
  });

  it("names a repeated sign-up the same, so it's delivered once, and a changed one differently", async () => {
    await send();
    await send();
    await send(form({ note: "Free on Fridays." }));

    const [first, again, changed] = sent().map((email) => email.idempotencyKey);
    expect(again).toBe(first);
    expect(changed).not.toBe(first);
  });
});

describe("volunteerSignupAction", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("seals in the ways to help the page offered, the page and the moment it was made", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-08T18:00:00Z"), toFake: ["Date"] });
    const action = volunteerSignupAction(["Blues in the Schools"], "/volunteer");

    vi.setSystemTime(new Date("2026-12-08T18:00:01Z"));
    expect(await action({ status: "idle" }, form())).toMatchObject({
      message: VOLUNTEER_MESSAGES.tooQuick,
    });

    vi.setSystemTime(new Date("2026-12-08T18:00:04Z"));
    expect(await action({ status: "idle" }, form({}, [...OFFERED]))).toMatchObject({
      status: "sent",
    });
    expect(sent()[0].text).toMatch(/Can help with +Blues in the Schools\n/);
    expect(sent()[0].text).toContain("https://obs.example.org/volunteer");
  });
});
