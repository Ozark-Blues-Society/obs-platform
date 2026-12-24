// @vitest-environment node
// The Zeffy contact upsert and move, through the real client, against a stand-in for Zeffy that
// answers with the fixtures. Zeffy has no test mode, so a net guard refuses every network connection, and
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
import {
  moveZeffyContact,
  upsertZeffyContact,
  type ContactDetails,
  type MemberContact,
} from "./contacts";
import { donorContact, memberContact, zeffyErrors, zeffyList } from "./fixtures";
import {
  updateContactRequestSchema,
  upsertContactRequestSchema,
  ZEFFY_SPEC_SNAPSHOT,
} from "./schemas";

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

describe("moveZeffyContact", () => {
  /** Jesse's address before they changed it on My Account; JESSE has the new one. */
  const OLD_EMAIL = "jesse.carter@old.example.com";
  /** Jesse's contact as Zeffy has it before the move: filed under the old address. */
  const oldContact = { ...memberContact, email: OLD_EMAIL };
  const API = spec.servers[0].url;
  let consoleWarn: MockInstance;

  beforeEach(() => {
    consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleWarn.mockRestore();
  });

  /** The one warning logged, checked for both of the member's addresses. */
  function warning(): string {
    expect(consoleWarn).toHaveBeenCalledOnce();
    const line = consoleWarn.mock.calls[0].join(" ");
    expect(line).toContain(JESSE.profileId);
    expect(line.toLowerCase()).not.toContain("jesse.carter");
    return line;
  }

  const search = `${API}/api/v1/contacts?email=${encodeURIComponent(OLD_EMAIL)}&limit=100`;

  it("does nothing while ZEFFY_API_KEY is unset", async () => {
    vi.stubEnv("ZEFFY_API_KEY", "");
    const sent = zeffyAnswering(answer(200, zeffyList([oldContact])));

    expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("off");
    expect(sent).toEqual([]);
  });

  it("gives the contact under the old address the new one, with the name and phone, in one PATCH", async () => {
    const sent = zeffyAnswering(answer(200, zeffyList([oldContact])), answer(200, memberContact));

    expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("moved");

    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET ${search}`,
      `PATCH ${API}/api/v1/contacts/${oldContact.id}`,
    ]);
    expect(spec.paths["/api/v1/contacts"].get).toBeDefined();
    expect(spec.paths["/api/v1/contacts/{id}"].patch).toBeDefined();
    expect(sent[1].authorization).toBe(`Bearer ${API_KEY}`);
    expect(sent[1].body).toStrictEqual({
      email: "jesse.carter@example.com",
      first_name: "Jesse",
      last_name: "Carter",
      phone_number: "+14795550106",
    });
    expect(updateContactRequestSchema.strict().safeParse(sent[1].body).success).toBe(true);
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it("finds the old contact whatever the case of its address, and leaves out what the profile lacks", async () => {
    const sent = zeffyAnswering(
      answer(200, zeffyList([{ ...oldContact, email: "Jesse.Carter@Old.Example.com" }])),
      answer(200, memberContact),
    );

    expect(await moveZeffyContact({ ...JESSE, lastName: null, phone: "" }, OLD_EMAIL)).toBe(
      "moved",
    );

    expect(sent[1].body).toStrictEqual({ email: JESSE.email, first_name: "Jesse" });
  });

  it("upserts under the new address when no contact has the old one", async () => {
    const sent = zeffyAnswering(answer(200, zeffyList([])), answer(201, memberContact));

    expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("created");

    expect(sent.map(({ method }) => method)).toEqual(["GET", "PUT"]);
    expect(sent[1].body).toStrictEqual({
      email: JESSE.email,
      first_name: "Jesse",
      last_name: "Carter",
      phone_number: "+14795550106",
    });
    expect(upsertContactRequestSchema.strict().safeParse(sent[1].body).success).toBe(true);
  });

  it("leaves alone a contact that has the old address only as its secondary one", async () => {
    // Zeffy's search matches secondary addresses too. That contact is filed under another address,
    // which a move would change.
    const sent = zeffyAnswering(answer(200, zeffyList([donorContact])), answer(200, memberContact));

    expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("updated");

    expect(sent.map(({ method }) => method)).toEqual(["GET", "PUT"]);
  });

  it("moves neither of two contacts under the old address, and says so", async () => {
    const twin = { ...oldContact, id: donorContact.id };
    const sent = zeffyAnswering(
      answer(200, zeffyList([oldContact, twin])),
      answer(200, memberContact),
    );

    expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("updated");

    expect(sent.map(({ method }) => method)).toEqual(["GET", "PUT"]);
    expect(warning()).toContain("2 Zeffy contacts, so none was moved");
  });

  it("upserts under the new address when another contact already has it, and says both remain", async () => {
    const sent = zeffyAnswering(
      answer(200, zeffyList([oldContact])),
      answer(409, zeffyErrors.emailAlreadyUsed),
      answer(200, memberContact),
    );

    expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("updated");

    expect(sent.map(({ method }) => method)).toEqual(["GET", "PATCH", "PUT"]);
    expect(warning()).toContain("merge the two in Zeffy");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("upserts under the new address when the contact was deleted since the search", async () => {
    const sent = zeffyAnswering(
      answer(200, zeffyList([oldContact])),
      answer(404, zeffyErrors.resourceNotFound),
      answer(201, memberContact),
    );

    expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("created");

    expect(sent.map(({ method }) => method)).toEqual(["GET", "PATCH", "PUT"]);
  });

  it("only upserts when the old address is the new one", async () => {
    const sent = zeffyAnswering(answer(200, memberContact));

    expect(await moveZeffyContact(JESSE, "Jesse.Carter@Example.com")).toBe("updated");

    expect(sent.map(({ method }) => method)).toEqual(["PUT"]);
  });

  it.each<[string, (Response | Error)[], string]>([
    ["the search fails", [answer(500, zeffyErrors.internalError)], "list contacts (HTTP 500"],
    [
      "Zeffy hasn't verified the Society yet",
      [answer(200, zeffyList([oldContact])), answer(403, zeffyErrors.organizationNotVerified)],
      "update a contact (HTTP 403, organization_not_verified)",
    ],
    [
      "Zeffy can't be reached",
      [
        answer(200, zeffyList([oldContact])),
        new TypeError("fetch failed: JESSE.CARTER@old.example.com to jesse.carter@example.com"),
      ],
      "TypeError: fetch failed: [address] to [address]",
    ],
  ])(
    "logs a failure without either address, and never throws: %s",
    async (_case, answers, logged) => {
      zeffyAnswering(...answers);

      expect(await moveZeffyContact(JESSE, OLD_EMAIL)).toBe("failed");

      const line = loggedLine();
      expect(line).toContain(`Moving the Zeffy contact of profile ${JESSE.profileId} failed`);
      expect(line).toContain(logged);
    },
  );
});
