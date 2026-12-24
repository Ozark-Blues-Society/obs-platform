// @vitest-environment node
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { EMAIL_CHANGE_MESSAGES } from "./email-change-state";
import { PASSWORD_MESSAGES } from "./password-state";
import { SIGN_IN_LINK_MIN_MS } from "./sign-in-state";

// A stand-in for Supabase: signInWithOtp() answers with `otpError`, getClaims() finds a session
// when `signedIn`, made by a password sign-in `signedInSecondsAgo` (or with the "amr" claim `amr`,
// when set), and signInWithPassword(), signOut(), updateUser() and verifyOtp() are mocks.
// The Auth calls exist only on createAuth()'s client, the one that tells Auth the visitor's address
// (lib/supabase/auth.ts); the data client only says who is signed in (lib/auth/user.ts) and reads
// the member's profile, whose address is `profileEmail`.
const supabase = vi.hoisted(() => ({
  otpError: null as { code: string; message: string } | null,
  signedIn: true,
  signedInSecondsAgo: 60,
  amr: undefined as unknown,
  // getClaims() fails from this call on (counted in `claimsCalls`): a token that just expired.
  failClaimsFrom: Infinity,
  claimsCalls: 0,
  profileEmail: "hazel.monroe@example.com" as string | null,
  profileError: null as { code: string; message: string } | null,
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  updateUser: vi.fn(),
  verifyOtp: vi.fn(),
}));

// Server code that runs after the answer (after() from next/server), and what a confirmed change
// of address runs there.
const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);
const followEmailChange = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("next/server", () => ({ after: (task: () => unknown) => afterTasks.push(task) }));
vi.mock("@/lib/account/email-change", () => ({ followEmailChange }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        ++supabase.claimsCalls >= supabase.failClaimsFrom
          ? { data: null, error: { name: "AuthApiError", message: "JWT expired" } }
          : supabase.signedIn
            ? {
                data: {
                  claims: {
                    sub: "member-id",
                    email: "hazel.monroe@example.com",
                    amr:
                      supabase.amr === undefined
                        ? [
                            {
                              method: "password",
                              timestamp:
                                Math.floor(Date.now() / 1000) - supabase.signedInSecondsAgo,
                            },
                          ]
                        : supabase.amr,
                  },
                },
                error: null,
              }
            : { data: null, error: null },
    },
    from: (table: string) => {
      expect(table).toBe("profiles");
      const query = {
        select: (columns: string) => {
          expect(columns).toBe("email");
          return query;
        },
        eq: (column: string, value: unknown) => {
          expect([column, value]).toEqual(["id", "member-id"]);
          return query;
        },
        maybeSingle: async () => ({
          data: supabase.profileError ? null : { email: supabase.profileEmail },
          error: supabase.profileError,
        }),
      };
      return query;
    },
  }),
  createAuth: async () => ({
    signInWithOtp: async () => ({
      data: { user: null, session: null },
      error: supabase.otpError,
    }),
    signInWithPassword: supabase.signInWithPassword,
    signOut: supabase.signOut,
    updateUser: supabase.updateUser,
    verifyOtp: supabase.verifyOtp,
  }),
}));

const {
  confirmEmailChange,
  confirmSignIn,
  requestEmailChange,
  sendSignInLink,
  setPassword,
  signInWithPassword,
  signOut,
} = await import("./actions");

const EMAIL = "casey.brooks@example.com";

function emailForm(email: string): FormData {
  const formData = new FormData();
  formData.set("email", email);
  return formData;
}

describe("sendSignInLink", () => {
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    vi.useFakeTimers();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    supabase.otpError = null;
  });

  /** Asks for a link as the form does, and lets the minimum time (SIGN_IN_LINK_MIN_MS) pass. */
  async function askForLink(email: string) {
    const answer = sendSignInLink({ status: "idle" }, emailForm(email));
    await vi.advanceTimersByTimeAsync(SIGN_IN_LINK_MIN_MS);
    return answer;
  }

  it("says the link was sent, and logs nothing, when Supabase sends it", async () => {
    await expect(askForLink(EMAIL)).resolves.toEqual({ status: "sent", email: EMAIL });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["a member's address", null],
    ["an address that isn't a member's", { code: "otp_disabled", message: "Signups not allowed" }],
    ["a fault", { code: "unexpected_failure", message: "Database error" }],
  ])("answers no sooner than the minimum time for %s", async (_case, otpError) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    supabase.otpError = otpError;
    let answered = false;
    const answer = sendSignInLink({ status: "idle" }, emailForm(EMAIL)).finally(() => {
      answered = true;
    });

    // Supabase has long answered, but the timing mustn't say which of these it was.
    await vi.advanceTimersByTimeAsync(SIGN_IN_LINK_MIN_MS - 1);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toBe(true);
    await answer;
  });

  it("explains a typing mistake at once, without asking Supabase", async () => {
    let answered = false;
    const answer = sendSignInLink({ status: "idle" }, emailForm("not an address")).finally(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(answered).toBe(true);
    await expect(answer).resolves.toMatchObject({ status: "error" });
  });

  it.each([
    ["the project's hourly email cap", "email rate limit exceeded"],
    [
      "a repeat request for the same address",
      "For security purposes, you can only request this after 42 seconds.",
    ],
  ])("still says sent, but logs a warning, for %s", async (_case, message) => {
    supabase.otpError = { code: "over_email_send_rate_limit", message };

    await expect(askForLink(EMAIL)).resolves.toEqual({ status: "sent", email: EMAIL });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.any(String), "over_email_send_rate_limit", message);
    // Server logs aren't the place for members' addresses.
    expect(JSON.stringify(warn.mock.calls)).not.toContain(EMAIL);
  });

  it("logs nothing for an address that isn't a member's", async () => {
    supabase.otpError = { code: "otp_disabled", message: "Signups not allowed for otp" };

    await expect(askForLink(EMAIL)).resolves.toEqual({ status: "sent", email: EMAIL });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("confirmSignIn", () => {
  // Shaped like the token hashes in the local stack's sign-in emails. Made up.
  const TOKEN_HASH = "pkce_aaae5edb8e194c16ef3d8e7db84281734180e6bae15c4d401faf5847";
  let error: MockInstance<typeof console.error>;

  function confirmForm(fields: Record<string, string>): FormData {
    const formData = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      formData.set(name, value);
    }
    return formData;
  }

  /** What redirect() throws for `path`, as Next.js encodes it. */
  function redirectTo(path: string) {
    return { digest: expect.stringContaining(`;${path};`) };
  }

  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    supabase.verifyOtp.mockReset();
    supabase.verifyOtp.mockResolvedValue({ data: { user: {}, session: {} }, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("verifies the link's token hash and goes to the page that asked", async () => {
    await expect(
      confirmSignIn(confirmForm({ token_hash: TOKEN_HASH, next: "/events?month=12" })),
    ).rejects.toMatchObject(redirectTo("/events?month=12"));
    expect(supabase.verifyOtp).toHaveBeenCalledExactlyOnceWith({
      type: "email",
      token_hash: TOKEN_HASH,
    });
  });

  it.each([
    ["there's no next", {}],
    ["next leads off the site", { next: "/.//evil.example" }],
  ])("goes to My Account when %s", async (_case, fields) => {
    await expect(
      confirmSignIn(confirmForm({ token_hash: TOKEN_HASH, ...fields })),
    ).rejects.toMatchObject(redirectTo("/account"));
  });

  it("sends a used or expired link to the sign-in page's explanation, and logs nothing", async () => {
    supabase.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "otp_expired", message: "Email link is invalid or has expired" },
    });

    await expect(
      confirmSignIn(confirmForm({ token_hash: TOKEN_HASH, next: "/events" })),
    ).rejects.toMatchObject(redirectTo("/sign-in?error=link-expired"));
    expect(error).not.toHaveBeenCalled();
  });

  it("doesn't ask Supabase when there's no token hash", async () => {
    await expect(confirmSignIn(confirmForm({ token_hash: "" }))).rejects.toMatchObject(
      redirectTo("/sign-in?error=link-expired"),
    );
    expect(supabase.verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an error that isn't about the link",
      () =>
        supabase.verifyOtp.mockResolvedValue({
          data: { user: null, session: null },
          error: { code: "unexpected_failure", message: "Database error" },
        }),
    ],
    ["a failed request", () => supabase.verifyOtp.mockRejectedValue(new TypeError("fetch failed"))],
  ])("sends the member to the explanation, and logs why, after %s", async (_case, fail) => {
    fail();

    await expect(confirmSignIn(confirmForm({ token_hash: TOKEN_HASH }))).rejects.toMatchObject(
      redirectTo("/sign-in?error=link-expired"),
    );
    expect(error).toHaveBeenCalledOnce();
    // After a passing fault the link still works, so its token hash stays out of the logs.
    expect(inspect(error.mock.calls)).not.toContain(TOKEN_HASH);
  });
});

describe("setPassword", () => {
  const NEW_PASSWORD = "delta blues forever";
  let error: MockInstance<typeof console.error>;

  function passwordForm(password: string, confirm: string): FormData {
    const formData = new FormData();
    formData.set("password", password);
    formData.set("confirm", confirm);
    return formData;
  }

  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    supabase.updateUser.mockReset();
    supabase.updateUser.mockResolvedValue({ data: { user: {} }, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    supabase.signedIn = true;
  });

  it("saves the new password for the signed-in member", async () => {
    await expect(
      setPassword({ status: "idle" }, passwordForm(NEW_PASSWORD, NEW_PASSWORD)),
    ).resolves.toEqual({ status: "saved" });
    expect(supabase.updateUser).toHaveBeenCalledExactlyOnceWith({ password: NEW_PASSWORD });
  });

  it("sends a visitor to sign in first and changes nothing", async () => {
    supabase.signedIn = false;

    await expect(
      setPassword({ status: "idle" }, passwordForm(NEW_PASSWORD, NEW_PASSWORD)),
    ).rejects.toMatchObject({
      digest: expect.stringContaining(";/sign-in?next=%2Faccount%2Fpassword;"),
    });
    expect(supabase.updateUser).not.toHaveBeenCalled();
  });

  it("explains a typing problem without asking Supabase", async () => {
    await expect(
      setPassword({ status: "idle" }, passwordForm(NEW_PASSWORD, "delta blues for ever")),
    ).resolves.toEqual({ status: "error", field: "confirm", message: PASSWORD_MESSAGES.mismatch });
    expect(supabase.updateUser).not.toHaveBeenCalled();
  });

  it("explains a refusal that has a reason, and logs nothing", async () => {
    supabase.updateUser.mockResolvedValue({
      data: { user: null },
      error: { code: "same_password", message: "New password should be different." },
    });

    await expect(
      setPassword({ status: "idle" }, passwordForm(NEW_PASSWORD, NEW_PASSWORD)),
    ).resolves.toEqual({
      status: "error",
      field: "password",
      message: PASSWORD_MESSAGES.samePassword,
    });
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an error Supabase gives no reason for",
      () =>
        supabase.updateUser.mockResolvedValue({
          data: { user: null },
          error: { code: "unexpected_failure", message: "Database error" },
        }),
    ],
    [
      "a failed request",
      () => supabase.updateUser.mockRejectedValue(new TypeError("fetch failed")),
    ],
  ])("says the password wasn't saved, and logs why, after %s", async (_case, fail) => {
    fail();

    await expect(
      setPassword({ status: "idle" }, passwordForm(NEW_PASSWORD, NEW_PASSWORD)),
    ).resolves.toEqual({
      status: "error",
      field: "password",
      message: PASSWORD_MESSAGES.unavailable,
    });
    expect(error).toHaveBeenCalledOnce();
    // Passwords never go in the server logs.
    expect(inspect(error.mock.calls)).not.toContain(NEW_PASSWORD);
  });
});

// Password sign-in and sign-out count against Supabase Auth's rate limits like the calls above, so
// they must go through createAuth() too (security review finding F5): the data client's auth has
// neither call here.
describe("signInWithPassword", () => {
  const PASSWORD = "obs-local-dev";
  let error: MockInstance<typeof console.error>;

  function signInForm(fields: Record<string, string>): FormData {
    const formData = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      formData.set(name, value);
    }
    return formData;
  }

  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    supabase.signInWithPassword.mockReset();
    supabase.signInWithPassword.mockResolvedValue({ data: { user: {}, session: {} }, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("signs in through the client that tells Auth the visitor's address, then goes on", async () => {
    await expect(
      signInWithPassword(
        { status: "idle" },
        signInForm({ email: EMAIL, password: PASSWORD, next: "/events" }),
      ),
    ).rejects.toMatchObject({ digest: expect.stringContaining(";/events;") });
    expect(supabase.signInWithPassword).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      password: PASSWORD,
    });
    expect(error).not.toHaveBeenCalled();
  });
});

describe("signOut", () => {
  beforeEach(() => {
    supabase.signOut.mockReset();
    supabase.signOut.mockResolvedValue({ error: null });
  });

  it("signs out on this device through the same client, then goes to the home page", async () => {
    await expect(signOut()).rejects.toMatchObject({ digest: expect.stringContaining(";/;") });
    expect(supabase.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });
});

// Changing the sign-in address (op-0vy.31) goes through createAuth() as well: the data client's auth
// has neither updateUser() nor verifyOtp() here.
describe("requestEmailChange", () => {
  const NEW_EMAIL = "hazel.blues@example.org";
  let error: MockInstance<typeof console.error>;

  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    supabase.updateUser.mockReset();
    supabase.updateUser.mockResolvedValue({ data: { user: {} }, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    supabase.signedIn = true;
    supabase.signedInSecondsAgo = 60;
    supabase.amr = undefined;
    supabase.failClaimsFrom = Infinity;
    supabase.claimsCalls = 0;
    supabase.profileEmail = "hazel.monroe@example.com";
    supabase.profileError = null;
  });

  it("asks Supabase Auth for the change and says which two addresses get a link", async () => {
    await expect(
      requestEmailChange({ status: "idle" }, emailForm(" Hazel.Blues@Example.org ")),
    ).resolves.toEqual({ status: "sent", current: "hazel.monroe@example.com", email: NEW_EMAIL });
    expect(supabase.updateUser).toHaveBeenCalledExactlyOnceWith({ email: NEW_EMAIL });
    expect(error).not.toHaveBeenCalled();
  });

  it("sends a visitor to sign in first and changes nothing", async () => {
    supabase.signedIn = false;

    await expect(
      requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL)),
    ).rejects.toMatchObject({
      digest: expect.stringContaining(";/sign-in?next=%2Faccount%2Femail;"),
    });
    expect(supabase.updateUser).not.toHaveBeenCalled();
  });

  it("asks a member who signed in on this device over 10 minutes ago to sign in again first", async () => {
    supabase.signedInSecondsAgo = 10 * 60 + 5;

    await expect(requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL))).resolves.toEqual({
      status: "sign-in-again",
    });
    expect(supabase.updateUser).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("takes a sign-in from just under 10 minutes ago", async () => {
    supabase.signedInSecondsAgo = 10 * 60 - 5;

    await expect(
      requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL)),
    ).resolves.toMatchObject({ status: "sent" });
    expect(supabase.updateUser).toHaveBeenCalledOnce();
  });

  it("goes by the session's latest sign-in, and counts one without a time as too old", async () => {
    const now = Math.floor(Date.now() / 1000);
    supabase.amr = [
      { method: "otp", timestamp: now - 60 },
      { method: "password", timestamp: now - 3600 },
    ];
    await expect(
      requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL)),
    ).resolves.toMatchObject({ status: "sent" });

    supabase.updateUser.mockClear();
    supabase.amr = ["password"];
    await expect(requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL))).resolves.toEqual({
      status: "sign-in-again",
    });
    expect(supabase.updateUser).not.toHaveBeenCalled();
  });

  it("asks for a new sign-in when the session can't be read a second time", async () => {
    // requireUser reads the session first; the sign-in time is read after it.
    supabase.claimsCalls = 0;
    supabase.failClaimsFrom = 2;

    await expect(requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL))).resolves.toEqual({
      status: "sign-in-again",
    });
    expect(supabase.updateUser).not.toHaveBeenCalled();
  });

  it.each([
    ["an address that isn't one", "hazel.example.org", EMAIL_CHANGE_MESSAGES.invalid],
    ["the address they sign in with", "HAZEL.MONROE@example.com", EMAIL_CHANGE_MESSAGES.same],
  ])("explains %s without asking Supabase", async (_case, typed, message) => {
    await expect(requestEmailChange({ status: "idle" }, emailForm(typed))).resolves.toEqual({
      status: "error",
      email: typed.toLowerCase(),
      message,
    });
    expect(supabase.updateUser).not.toHaveBeenCalled();
  });

  it("compares with the profile's address, which follows a change at once, not the session's", async () => {
    // The session (getClaims) still says hazel.monroe@: it was made before the last change.
    supabase.profileEmail = NEW_EMAIL;

    await expect(requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL))).resolves.toEqual({
      status: "error",
      email: NEW_EMAIL,
      message: EMAIL_CHANGE_MESSAGES.same,
    });
    await expect(
      requestEmailChange({ status: "idle" }, emailForm("hazel.monroe@example.com")),
    ).resolves.toEqual({ status: "sent", current: NEW_EMAIL, email: "hazel.monroe@example.com" });
  });

  it("takes the session's address when the profile has none", async () => {
    supabase.profileEmail = null;

    await expect(requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL))).resolves.toEqual({
      status: "sent",
      current: "hazel.monroe@example.com",
      email: NEW_EMAIL,
    });
  });

  it.each([
    ["email_exists", EMAIL_CHANGE_MESSAGES.taken],
    ["over_email_send_rate_limit", EMAIL_CHANGE_MESSAGES.tooSoon],
  ])("explains a refusal (%s), and logs nothing", async (code, message) => {
    supabase.updateUser.mockResolvedValue({ data: { user: null }, error: { code, status: 422 } });

    await expect(requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL))).resolves.toEqual({
      status: "error",
      email: NEW_EMAIL,
      message,
    });
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an error Supabase gives no reason for",
      () =>
        supabase.updateUser.mockResolvedValue({
          data: { user: null },
          error: {
            code: "email_address_not_authorized",
            status: 400,
            message: `Email address "${NEW_EMAIL}" cannot be used as it is not authorized`,
          },
        }),
    ],
    [
      "a failed request",
      () => supabase.updateUser.mockRejectedValue(new TypeError("fetch failed")),
    ],
    [
      "a profile that can't be read",
      () => {
        supabase.profileError = { code: "57014", message: "canceling statement" };
      },
    ],
  ])("says the address can't be changed now, and logs why, after %s", async (_case, fail) => {
    fail();

    await expect(requestEmailChange({ status: "idle" }, emailForm(NEW_EMAIL))).resolves.toEqual({
      status: "error",
      email: NEW_EMAIL,
      message: EMAIL_CHANGE_MESSAGES.unavailable,
    });
    expect(error).toHaveBeenCalledOnce();
    // Addresses stay out of the server logs: some of Auth's messages repeat them.
    expect(inspect(error.mock.calls)).not.toContain(NEW_EMAIL);
  });
});

describe("confirmEmailChange", () => {
  const TOKEN_HASH = "pkce_bbbe5edb8e194c16ef3d8e7db84281734180e6bae15c4d401faf5847";
  const NEW_EMAIL = "hazel.blues@example.org";
  let error: MockInstance<typeof console.error>;

  function confirmForm(tokenHash: string): FormData {
    const formData = new FormData();
    formData.set("token_hash", tokenHash);
    return formData;
  }

  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    afterTasks.length = 0;
    followEmailChange.mockClear();
    supabase.verifyOtp.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("counts the first of the two links: Supabase Auth starts no session yet", async () => {
    // What auth-js makes of Auth's answer to the first link, {msg, code}.
    supabase.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: null });

    await expect(confirmEmailChange({ status: "idle" }, confirmForm(TOKEN_HASH))).resolves.toEqual({
      status: "confirmed-one",
    });
    expect(supabase.verifyOtp).toHaveBeenCalledExactlyOnceWith({
      type: "email_change",
      token_hash: TOKEN_HASH,
    });
    expect(afterTasks).toEqual([]);
  });

  it("changes the address with the second, then has MailerLite and Zeffy follow after answering", async () => {
    const user = { id: "member-id", email: NEW_EMAIL };
    supabase.verifyOtp.mockResolvedValue({
      data: { user, session: { access_token: "token", user } },
      error: null,
    });

    await expect(confirmEmailChange({ status: "idle" }, confirmForm(TOKEN_HASH))).resolves.toEqual({
      status: "changed",
      email: NEW_EMAIL,
    });
    expect(followEmailChange).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(1);
    await afterTasks[0]();
    expect(followEmailChange).toHaveBeenCalledExactlyOnceWith("member-id", NEW_EMAIL);
    expect(error).not.toHaveBeenCalled();
  });

  it("says a used or expired link is used up, and logs nothing", async () => {
    supabase.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "otp_expired", status: 403, message: "Email link is invalid or has expired" },
    });

    await expect(confirmEmailChange({ status: "idle" }, confirmForm(TOKEN_HASH))).resolves.toEqual({
      status: "expired",
    });
    expect(error).not.toHaveBeenCalled();
    expect(afterTasks).toEqual([]);
  });

  it("doesn't ask Supabase when the link lost its token hash", async () => {
    await expect(confirmEmailChange({ status: "idle" }, confirmForm(""))).resolves.toEqual({
      status: "expired",
    });
    expect(supabase.verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an error that isn't about the link",
      () =>
        supabase.verifyOtp.mockResolvedValue({
          data: { user: null, session: null },
          error: { code: "unexpected_failure", status: 500, message: "Database error" },
        }),
    ],
    ["a failed request", () => supabase.verifyOtp.mockRejectedValue(new TypeError("fetch failed"))],
  ])("says the change couldn't be confirmed, and logs why, after %s", async (_case, fail) => {
    fail();

    await expect(confirmEmailChange({ status: "idle" }, confirmForm(TOKEN_HASH))).resolves.toEqual({
      status: "error",
      message: EMAIL_CHANGE_MESSAGES.confirmUnavailable,
    });
    expect(error).toHaveBeenCalledOnce();
    // After a passing fault the link still works, so its token hash stays out of the logs.
    expect(inspect(error.mock.calls)).not.toContain(TOKEN_HASH);
    expect(afterTasks).toEqual([]);
  });
});
