import { execFileSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";
import { BLOG_SHOWN } from "./e2e/support/blog";
import { FAKE_API_KEY } from "./lib/mailerlite/fake-api";
import { ZEFFY_TEST_WEBHOOK_SECRET } from "./lib/zeffy/webhook-fixtures";

const PORT = Number(process.env.E2E_PORT ?? 3000);
const baseURL = `http://localhost:${PORT}`;
const isCI = !!process.env.CI;

// Content comes from a local stand-in for Sanity (e2e/support/sanity-stand-in.mts), never from
// Sanity itself: CI has no Sanity project, and tests must never touch a real one. The app finds the
// stand-in through these variables, which override any in .env.local. CI's build step sets the same
// values (.github/workflows/ci.yml), because Next.js reads NEXT_PUBLIC_SANITY_PROJECT_ID when it
// builds. The tokens are made-up ones the stand-in checks, to act like a private dataset: the
// read token reads, and the write token, which member gig submissions write drafts with (decision
// 0003), writes too. The write token is server-only, read at request time, so CI's build doesn't
// need it.
const STAND_IN_PORT = Number(process.env.SANITY_STAND_IN_PORT ?? PORT + 400);
const SANITY_STAND_IN_ENV = {
  NEXT_PUBLIC_SANITY_PROJECT_ID: "e2estandin",
  SANITY_API_HOST_STAND_IN: `http://127.0.0.1:${STAND_IN_PORT}`,
  SANITY_API_READ_TOKEN: "e2e-stand-in-token",
  SANITY_API_WRITE_TOKEN: "e2e-stand-in-write-token",
};

// One clock for the whole run: the e2e fixtures take their dates from E2E_CLOCK_ANCHOR
// (e2e/fixtures/clock.mts), and they load in more than one process, at different times: in the
// stand-in and in each test worker. Set here, in the runner, before it starts either: the stand-in
// gets it below, and the workers inherit it and keep it when they load this file again. Without it,
// a run that crossed midnight UTC had the two disagree on every event's date (bug op-73f.40). A
// stand-in you start yourself needs the same value: export it before starting both.
const CLOCK_ANCHOR = (process.env.E2E_CLOCK_ANCHOR ??= String(Date.now()));

// MailerLite is a local stand-in too (e2e/support/mailerlite-stand-in.mts), never MailerLite: tests
// must never reach a real account. With its made-up key, the app shows the blog's newsletter signup
// box and the email switches on My Account, and the server code that syncs member groups after a
// change talks to the stand-in. These are server-only values, read at request time, so CI's build
// doesn't need them.
const MAILERLITE_STAND_IN_PORT = Number(process.env.MAILERLITE_STAND_IN_PORT ?? PORT + 500);
const MAILERLITE_ENV = {
  MAILERLITE_API_KEY: FAKE_API_KEY,
  MAILERLITE_API_URL_STAND_IN: `http://127.0.0.1:${MAILERLITE_STAND_IN_PORT}`,
};

// The event pages' ticket prices and My tickets on My Account come from a local stand-in for Zeffy's
// API too (e2e/support/zeffy-stand-in.mts), with a made-up key of their own (lib/zeffy/stand-in.ts).
// The rest of the site still runs without Zeffy: ZEFFY_API_KEY stays empty (ZEFFY_ENV, below). A
// server-only value, read at request time, so CI's build doesn't need it.
const ZEFFY_STAND_IN_PORT = Number(process.env.ZEFFY_STAND_IN_PORT ?? PORT + 600);
const ZEFFY_STAND_IN_ENV = {
  ZEFFY_API_URL_STAND_IN: `http://127.0.0.1:${ZEFFY_STAND_IN_PORT}`,
};

// The blog is hidden unless the site is built with SHOW_BLOG=true (decision 0041). The tests run on
// the site as it launches, without it. With SHOW_BLOG=true only the tests that need the blog run,
// so CI builds and tests twice; build with the same value. Set for the app server too, so .env.local
// can't change it under `pnpm dev`.
const SHOW_BLOG = process.env.SHOW_BLOG === "true";

/**
 * The local stack's service role key, which the app server needs to email posters from the
 * moderation queue (backlog K-2): SUPABASE_SECRET_KEY, or what `supabase status` prints. Left in
 * process.env, so the test workers, which load this file again, don't ask again. Undefined when no
 * stack is running; the tests that need one fail on their own then.
 */
function localSecretKey(): string | undefined {
  if (!process.env.SUPABASE_SECRET_KEY) {
    try {
      const status = JSON.parse(
        execFileSync("supabase", ["status", "--output", "json"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
      ) as { SECRET_KEY?: string };
      if (status.SECRET_KEY) process.env.SUPABASE_SECRET_KEY = status.SECRET_KEY;
    } catch {
      // No stack, or no Supabase CLI.
    }
  }
  return process.env.SUPABASE_SECRET_KEY;
}

// The app's own emails (lib/email/send.ts) go to the local stack's Mailpit, never through Resend,
// whatever .env.local says: an empty RESEND_API_KEY here wins over it.
const SECRET_KEY = localSecretKey();
const EMAIL_ENV = {
  EMAIL_FROM: "onboarding@resend.dev",
  MAILPIT_URL: process.env.MAILPIT_URL ?? "http://127.0.0.1:54324",
  RESEND_API_KEY: "",
  ...(SECRET_KEY ? { SUPABASE_SECRET_KEY: SECRET_KEY } : {}),
};

// Zeffy has no test mode, and its API key and real webhook secret never go on the factory server
// or in CI (decision 0007). The app server runs without a key, whatever .env.local says, so nothing
// it does reaches Zeffy and the Studio's list of Zeffy ticket sales says Zeffy isn't connected. The
// webhook (backlog M-5) takes events signed with a made-up secret, the one the tests sign their
// fixtures with: a server-only value, read at request time, so CI's build doesn't need it.
const ZEFFY_ENV = { ZEFFY_API_KEY: "", ZEFFY_WEBHOOK_SECRET: ZEFFY_TEST_WEBHOOK_SECRET };

// Nothing leaves the machine, whichever spec runs. A spec whose pages ask for something elsewhere
// refuses it (context.route, or blockSanity()). Behind that, the pages and the request fixture send
// any request that isn't for loopback to a proxy at port 9 on loopback, where nothing listens, so a
// request a spec forgot fails at once (net::ERR_PROXY_CONNECTION_FAILED) instead of leaving. The
// site, the stand-ins and Supabase are all on loopback, which never goes through the proxy. It's on
// the projects, not in `use`: playwright.guide.config.ts reuses `use`, and its Studio screenshots
// need Sanity.
const OFFLINE = { proxy: { server: "http://127.0.0.1:9", bypass: "localhost,127.0.0.1" } };

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  [SHOW_BLOG ? "grep" : "grepInvert"]: new RegExp(BLOG_SHOWN),
  retries: isCI ? 2 : 0,
  workers: isCI ? 1 : undefined,
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...OFFLINE } },
    // Phone width from the Definition of done (390px), run in Chromium.
    { name: "phone", use: { ...devices["iPhone 13"], browserName: "chromium", ...OFFLINE } },
  ],
  webServer: [
    {
      command:
        "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/support/sanity-stand-in.mts",
      url: `http://127.0.0.1:${STAND_IN_PORT}/health`,
      reuseExistingServer: !isCI,
      timeout: 20_000,
      env: {
        SANITY_STAND_IN_PORT: String(STAND_IN_PORT),
        E2E_CLOCK_ANCHOR: CLOCK_ANCHOR,
        ...SANITY_STAND_IN_ENV,
      },
    },
    {
      command:
        "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/support/mailerlite-stand-in.mts",
      url: `${MAILERLITE_ENV.MAILERLITE_API_URL_STAND_IN}/health`,
      reuseExistingServer: !isCI,
      timeout: 20_000,
      env: { MAILERLITE_STAND_IN_PORT: String(MAILERLITE_STAND_IN_PORT) },
    },
    {
      command: "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/support/zeffy-stand-in.mts",
      url: `${ZEFFY_STAND_IN_ENV.ZEFFY_API_URL_STAND_IN}/health`,
      reuseExistingServer: !isCI,
      timeout: 20_000,
      env: { ZEFFY_STAND_IN_PORT: String(ZEFFY_STAND_IN_PORT) },
    },
    {
      // CI runs `pnpm build` first and tests the production server; locally the dev server is
      // reused.
      command: isCI ? `pnpm start --port ${PORT}` : `pnpm dev --port ${PORT}`,
      url: baseURL,
      reuseExistingServer: !isCI,
      timeout: 120_000,
      // SITE_URL: the site's own address, which links in the monthly newsletter and the emails
      // start with. CI has no .env.local to set it.
      env: {
        ...SANITY_STAND_IN_ENV,
        ...MAILERLITE_ENV,
        ...ZEFFY_STAND_IN_ENV,
        ...EMAIL_ENV,
        ...ZEFFY_ENV,
        SITE_URL: baseURL,
        SHOW_BLOG: SHOW_BLOG ? "true" : "",
      },
    },
  ],
});
