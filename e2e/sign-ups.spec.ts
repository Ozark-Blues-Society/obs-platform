import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type TestInfo } from "@playwright/test";
import { clearInbox, emailsTo, signInLinkFor } from "./support/mailpit";
import { PUBLISHABLE_KEY, secretKey, SUPABASE_URL } from "./support/supabase-auth";

// Nobody can make an account through Supabase Auth's API: sign-ups are off (`auth.enable_signup`
// in supabase/config.jsonc). So a session proves its email address, which My Account's email
// switches rely on. Accounts come only from server code with the service role. These tests call
// the local stack's Auth API the way anyone with the site's publishable key could. They don't use
// a page, so they run once, in the desktop project.
const inDesktop = (testInfo: TestInfo) => testInfo.project.name === "desktop";
const DESKTOP_ONLY = "No page: runs once, in the desktop project";

const ADDRESS_PREFIX = "sign-ups.";

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Deletes the accounts in `made` and every account with this test run's addresses. Only its own:
 * the other test may be running in another worker.
 */
async function deleteTestAccounts(admin: SupabaseClient, run: string, made = new Set<string>()) {
  const { data, error } = await admin
    .from("profiles")
    .select("id")
    .like("email", `${ADDRESS_PREFIX}${run}.%@example.com`);
  expect(error).toBeNull();
  for (const id of new Set([...made, ...(data ?? []).map((row) => row.id as string)])) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/**
 * Calls Supabase Auth with only the publishable key, as a visitor's browser or script can. An
 * account that comes back (only from a stack that allows sign-ups) goes into `made`.
 */
async function callAuth(request: APIRequestContext, made: Set<string>, path: string, data: object) {
  const response = await request.post(`${SUPABASE_URL}/auth/v1${path}`, {
    headers: { apikey: PUBLISHABLE_KEY },
    data,
  });
  const body = (await response.json()) as {
    error_code?: string;
    access_token?: string;
    id?: string;
    user?: { id?: string };
  };
  const id = body.user?.id ?? body.id;
  if (id) made.add(id);
  return { status: response.status(), errorCode: body.error_code, session: "access_token" in body };
}

test("Supabase Auth makes no account for anyone who asks", async ({ request }, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const settings = await request.get(`${SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: PUBLISHABLE_KEY },
  });
  expect(settings.ok()).toBe(true);
  const { disable_signup } = (await settings.json()) as { disable_signup?: boolean };
  expect(
    disable_signup,
    "This stack allows sign-ups. Restart it (supabase stop, then supabase start) so it reads " +
      "auth.enable_signup from supabase/config.jsonc.",
  ).toBe(true);

  const admin = adminClient();
  const made = new Set<string>();
  const run = randomBytes(4).toString("hex");
  const address = (name: string) => `${ADDRESS_PREFIX}${run}.${name}@example.com`;
  try {
    // An address and a password: before, this gave back a signed-in, confirmed account.
    const withPassword = await callAuth(request, made, "/signup", {
      email: address("password"),
      password: randomBytes(12).toString("base64url"),
    });
    expect(withPassword).toEqual({ status: 422, errorCode: "signup_disabled", session: false });

    // A sign-in link that may make an account (the site's own requests never ask for one), and
    // the older magic link route: Auth would sign a new address up and email it a link.
    for (const [path, data] of [
      ["/otp", { email: address("otp"), create_user: true }],
      ["/magiclink", { email: address("magiclink") }],
    ] as const) {
      await clearInbox(request, data.email);
      expect(await callAuth(request, made, path, data), path).toEqual({
        status: 422,
        errorCode: "signup_disabled",
        session: false,
      });
      expect(await emailsTo(request, data.email), `emails after ${path}`).toEqual([]);
    }

    // No address at all asks for an anonymous account, which is off as well.
    expect(await callAuth(request, made, "/signup", {})).toEqual({
      status: 422,
      errorCode: "anonymous_provider_disabled",
      session: false,
    });

    const { data: profiles, error } = await admin
      .from("profiles")
      .select("email")
      .like("email", `${ADDRESS_PREFIX}${run}.%`);
    expect(error).toBeNull();
    expect(profiles).toEqual([]);
    expect([...made]).toEqual([]);
  } finally {
    await deleteTestAccounts(admin, run, made);
  }
});

test("the service role still makes accounts, and they get sign-in links", async ({
  request,
}, testInfo) => {
  test.skip(!inDesktop(testInfo), DESKTOP_ONLY);
  const admin = adminClient();
  const run = randomBytes(4).toString("hex");
  const email = `${ADDRESS_PREFIX}${run}.member@example.com`;
  try {
    // Confirmed when it's made, as every account the site makes has to be (README, Sign-in).
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    expect(error).toBeNull();
    expect(data.user?.email_confirmed_at).toBeTruthy();

    // The request the sign-in form makes (signInWithOtp with shouldCreateUser: false).
    await clearInbox(request, email);
    expect(await callAuth(request, new Set(), "/otp", { email, create_user: false })).toEqual({
      status: 200,
      errorCode: undefined,
      session: false,
    });
    expect((await signInLinkFor(request, email)).pathname).toBe("/auth/confirm");
  } finally {
    await deleteTestAccounts(admin, run);
  }
});
