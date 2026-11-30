// @vitest-environment node
// The Zeffy contact upsert, through the real client, against a stand-in for Zeffy that answers
// with the fixtures. Zeffy has no test mode, so a net guard refuses every network connection, and
// the suite fails if any test tried one.
import dns from "node:dns";
import { readFileSync } from "node:fs";
import net from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { upsertZeffyContact, type ContactDetails, type MemberContact } from "./contacts";
import { donorContact, memberContact, zeffyErrors } from "./fixtures";
import { upsertContactRequestSchema, ZEFFY_SPEC_SNAPSHOT } from "./schemas";

// --- Net guard -----------------------------------------------------------------------------------

/** Every connection a test tried. The first test (the control) clears its own. */
const attempts: string[] = [];

beforeAll(() => {
  vi.spyOn(net.Socket.prototype, "connect").mockImplementation(function (...args: unknown[]) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const { host, port } = (first ?? {}) as { host?: string; port?: number };
    attempts.push(`${host}:${port}`);
    throw new Error("Net guard: these tests don't connect anywhere");
  });
  vi.spyOn(dns, "lookup").mockImplementation(((hostname: string) => {
    attempts.push(`DNS ${hostname}`);
    throw new Error(`Net guard: these tests don't look up ${hostname}`);
  }) as unknown as typeof dns.lookup);
});

afterAll(() => {
  vi.restoreAllMocks();
  expect(attempts, "network connections the tests tried").toEqual([]);
});

// --- The stand-in --------------------------------------------------------------------------------

const API_KEY = "made-up-zeffy-key";

interface Sent {
  method: string;
  url: string;
  authorization: string | null;
  body: unknown;
}

/** An answer from the stand-in: JSON unless `body` is a string. */
function answer(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Puts a stand-in for Zeffy in place of fetch. It gives these answers, in order. */
function zeffyAnswering(...answers: (Response | Error)[]) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    sent.push({
      method: init.method ?? "GET",
      url: String(input),
      authorization: new Headers(init.headers).get("authorization"),
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    const next = answers.shift();
    if (!next) throw new Error("The stand-in for Zeffy has no answer left");
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetch);
  return sent;
}

const spec = JSON.parse(
  readFileSync(new URL(`../../${ZEFFY_SPEC_SNAPSHOT}`, import.meta.url), "utf8"),
) as { servers: { url: string }[]; paths: Record<string, Record<string, unknown>> };

/** The fixture member who has memberContact in Zeffy. */
const JESSE: MemberContact = {
  profileId: "00000000-0000-4000-8100-000000000006",
  email: memberContact.email,
  firstName: memberContact.first_name,
  lastName: memberContact.last_name,
  phone: memberContact.phone_number,
};

let consoleError: MockInstance;

beforeEach(() => {
  vi.stubEnv("ZEFFY_API_KEY", API_KEY);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  // Not vi.restoreAllMocks(): that would take the net guard down too.
  consoleError.mockRestore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** The one line logged, checked for the member's address. */
function loggedLine(): string {
  expect(consoleError).toHaveBeenCalledOnce();
  const line = consoleError.mock.calls[0].join(" ");
  expect(line).toContain(`profile ${JESSE.profileId}`);
  expect(line.toLowerCase()).not.toContain(JESSE.email);
  expect(line.toLowerCase()).not.toContain("jesse.carter");
  return line;
}

// --- Tests ---------------------------------------------------------------------------------------

describe("the net guard", () => {
  it("stops a real request (control), which the upsert logs and swallows", async () => {
    expect(await upsertZeffyContact(JESSE)).toBe("failed");
    expect(attempts.some((attempt) => attempt.includes("api.zeffy.com"))).toBe(true);
    expect(loggedLine()).toContain("TypeError: fetch failed");
    attempts.length = 0;
  });
});

describe("upsertZeffyContact", () => {
  it("does nothing while ZEFFY_API_KEY is unset", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "");
    const sent = zeffyAnswering(answer(200, memberContact));

    expect(await upsertZeffyContact(JESSE)).toBe("off");
    expect(sent).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("sends the member's email, name and phone in one PUT /contacts, as the spec has it", async () => {
    const sent = zeffyAnswering(answer(200, memberContact));

    expect(await upsertZeffyContact(JESSE)).toBe("updated");

    expect(sent).toHaveLength(1);
    const [request] = sent;
    expect(request.method).toBe("PUT");
    expect(request.url).toBe(`${spec.servers[0].url}/api/v1/contacts`);
    expect(spec.paths["/api/v1/contacts"].put).toBeDefined();
    expect(request.authorization).toBe(`Bearer ${API_KEY}`);
    expect(request.body).toStrictEqual({
      email: "jesse.carter@example.com",
      first_name: "Jesse",
      last_name: "Carter",
      phone_number: "+14795550106",
    });
    expect(upsertContactRequestSchema.strict().safeParse(request.body).success).toBe(true);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("sends the address exactly as it's given: the webhook passes the buyer's, as Zeffy has it", async () => {
    const sent = zeffyAnswering(new Error("Zeffy can't be reached at Jesse.Carter@Example.com"));

    expect(await upsertZeffyContact({ ...JESSE, email: "Jesse.Carter@Example.com" })).toBe(
      "failed",
    );

    expect((sent[0].body as { email: string }).email).toBe("Jesse.Carter@Example.com");
    // The log line still leaves it out, whatever its case.
    expect(loggedLine()).toContain("[address]");
    expect(loggedLine().toLowerCase()).not.toContain("jesse.carter@example.com");
  });

  it("says when Zeffy had no contact with that email and created one", async () => {
    zeffyAnswering(answer(201, donorContact));
    const sam = {
      profileId: "00000000-0000-4000-8100-000000000099",
      email: donorContact.email,
      firstName: donorContact.first_name,
      lastName: donorContact.last_name,
      phone: null,
    };
    expect(await upsertZeffyContact(sam)).toBe("created");
  });

  const blank: ContactDetails = { firstName: null, lastName: null, phone: null };
  it.each<[string, Partial<MemberContact>, ContactDetails | undefined, object]>([
    [
      "leaves out what the profile doesn't have, which Zeffy may know from a ticket or a donation",
      { lastName: null, phone: null },
      undefined,
      { first_name: "Jesse" },
    ],
    [
      "leaves them out when they were blank before the change as well",
      { lastName: null, phone: null },
      { ...blank, firstName: "Jess", phone: "" },
      { first_name: "Jesse" },
    ],
    [
      "clears in Zeffy what the member just emptied",
      { lastName: null, phone: null },
      { firstName: "Jesse", lastName: "Carter", phone: "(479) 555-0106" },
      { first_name: "Jesse", last_name: null, phone_number: null },
    ],
    [
      "sends a first name only when there is one",
      { firstName: null, lastName: "", phone: "479 555 0106 x12" },
      blank,
      { phone_number: "479 555 0106 x12" },
    ],
  ])("%s", async (_case, change, previous, fields) => {
    const sent = zeffyAnswering(answer(200, memberContact));

    expect(await upsertZeffyContact({ ...JESSE, ...change }, previous)).toBe("updated");

    expect(sent[0].body).toStrictEqual({ email: JESSE.email, ...fields });
    expect(upsertContactRequestSchema.strict().safeParse(sent[0].body).success).toBe(true);
  });

  it.each<[string, (Response | Error)[], string]>([
    [
      "Zeffy hasn't verified the Society yet",
      [answer(403, zeffyErrors.organizationNotVerified)],
      "ZeffyError: Zeffy refused to upsert a contact (HTTP 403, organization_not_verified)",
    ],
    ["the key is wrong", [answer(401, zeffyErrors.invalidApiKey)], "(HTTP 401, invalid_api_key)"],
    [
      // Zeffy's message for this one repeats the address.
      "another write to the email keeps winning",
      [answer(409, zeffyErrors.emailAlreadyUsed), answer(409, zeffyErrors.emailAlreadyUsed)],
      "(HTTP 409, email_already_used, on email)",
    ],
    ["Zeffy fails", [answer(500, zeffyErrors.internalError)], "(HTTP 500, internal_error)"],
    [
      "Zeffy's answer breaks the spec",
      [answer(200, { ...memberContact, object: "customer" })],
      "ZeffyResponseError: Zeffy's answer to the request to upsert a contact doesn't match",
    ],
    [
      "Zeffy can't be reached",
      [new TypeError("fetch failed: JESSE.CARTER@example.com timed out")],
      "TypeError: fetch failed: [address] timed out",
    ],
  ])("logs a failure without the address, and never throws: %s", async (_case, answers, logged) => {
    zeffyAnswering(...answers);

    expect(await upsertZeffyContact(JESSE)).toBe("failed");

    expect(loggedLine()).toContain(logged);
  });

  const tooMany = (retryAfter: string) =>
    answer(429, zeffyErrors.rateLimitExceeded, { "retry-after": retryAfter });

  it("waits out a 429 that fits in its 10 seconds, then sends again", async () => {
    vi.useFakeTimers();
    const sent = zeffyAnswering(tooMany("10"), answer(200, memberContact));

    const result = upsertZeffyContact(JESSE);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await result).toBe("updated");
    expect(sent).toHaveLength(2);
  });

  it.each(["11", "60"])("gives up at once when Zeffy asks to wait %s seconds", async (wait) => {
    vi.useFakeTimers();
    const sent = zeffyAnswering(tooMany(wait), answer(200, memberContact));

    // No time passes: a wait would leave this pending.
    expect(await upsertZeffyContact(JESSE)).toBe("failed");

    expect(sent).toHaveLength(1);
    expect(loggedLine()).toContain("(HTTP 429, rate_limit_exceeded)");
  });

  it("logs a misconfigured key without its value, and never throws", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "whsec_made-up-signing-secret");
    const sent = zeffyAnswering(answer(200, memberContact));

    expect(await upsertZeffyContact(JESSE)).toBe("failed");

    expect(sent).toEqual([]);
    const line = loggedLine();
    expect(line).toContain("ZEFFY_API_KEY holds the webhook signing secret");
    expect(line).not.toContain("made-up-signing-secret");
  });
});
