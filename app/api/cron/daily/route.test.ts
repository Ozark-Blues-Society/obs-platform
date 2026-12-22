// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DailyJobsSummary } from "@/lib/jobs/daily";

// Stand-ins for the jobs and what they're given. lib/jobs/daily.test.ts tests the jobs themselves.
const jobs = vi.hoisted(() => ({ runDailyJobs: vi.fn(), ZEFFY_SHARE_MS: 5_000 }));
vi.mock("@/lib/jobs/daily", () => jobs);

const store = vi.hoisted(() => ({
  store: { kind: "membership store" },
  formerMembers: { kind: "former member store" },
  listings: { kind: "listing store" },
}));
vi.mock("@/lib/jobs/membership-store", () => ({
  createMembershipStore: vi.fn(() => store.store),
}));
vi.mock("@/lib/jobs/former-member-store", () => ({
  createFormerMemberStore: vi.fn(() => store.formerMembers),
}));
vi.mock("@/lib/jobs/listing-store", () => ({
  createListingStore: vi.fn(() => store.listings),
}));

const admin = vi.hoisted(() => ({ client: { kind: "service role client" } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => admin.client) }));

const email = vi.hoisted(() => ({ send: vi.fn(), getEmailSender: vi.fn() }));
vi.mock("@/lib/email/send", () => ({ getEmailSender: email.getEmailSender }));

const mailerLite = vi.hoisted(() => ({
  client: { kind: "MailerLite client" },
  store: { kind: "MailerLite store" },
  getMailerLiteClient: vi.fn(),
}));
vi.mock("@/lib/mailerlite/client", () => ({
  getMailerLiteClient: mailerLite.getMailerLiteClient,
  MAILERLITE_ENV: ["MAILERLITE_API_KEY", "MAILERLITE_API_URL_STAND_IN"],
}));
const zeffy = vi.hoisted(() => ({
  job: vi.fn(),
  zeffyReconciliationJob: vi.fn(),
}));
vi.mock("@/lib/zeffy/run-events", () => ({ zeffyReconciliationJob: zeffy.zeffyReconciliationJob }));
vi.mock("@/lib/mailerlite/store", () => ({
  createMailerLiteStore: vi.fn(() => mailerLite.store),
}));
const settings = vi.hoisted(() => ({ zeffySendsRenewalReminders: vi.fn() }));
vi.mock("@/sanity/content/renewal-reminders", () => settings);
const gigs = vi.hoisted(() => ({
  store: { kind: "gig sender store" },
  gigSenderStore: vi.fn(),
}));
vi.mock("@/sanity/content/gig-submissions", () => ({ gigSenderStore: gigs.gigSenderStore }));

const { POST } = await import("./route");
const { createMembershipStore } = await import("@/lib/jobs/membership-store");
const { createFormerMemberStore } = await import("@/lib/jobs/former-member-store");
const { createListingStore } = await import("@/lib/jobs/listing-store");
const { createMailerLiteStore } = await import("@/lib/mailerlite/store");

const SECRET = "a-long-random-cron-secret";

const SUMMARY: DailyJobsSummary = {
  ranAt: "2026-11-26T13:00:00.000Z",
  statuses: { active: 0, expiring: 1, lapsed: 1 },
  emails: {
    sent: { renewal_reminder: 1, renewal_last_reminder: 0, membership_lapsed: 1 },
    failed: 0,
    claimedElsewhere: 0,
    deferred: 0,
    zeffySendsRenewalReminders: false,
  },
  formerMembers: {
    deleted: 1,
    failed: 0,
    deferred: 0,
    paymentsWithoutMember: 2,
    gigNames: { removed: 1, failed: 0, deferred: 0 },
  },
  listings: {
    expired: 2,
    deleted: 1,
    photosDeleted: 1,
    reminders: { sent: 1, failed: 0, claimedElsewhere: 0, deferred: 0 },
  },
  mailerLite: "off",
  zeffy: "off",
  errors: [],
};

function cronRequest(authorization?: string): Request {
  return new Request("https://ozarkblues.example/api/cron/daily", {
    method: "POST",
    headers: authorization === undefined ? {} : { authorization },
  });
}

describe("POST /api/cron/daily", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("SITE_URL", "https://ozarkblues.example/");
    email.getEmailSender.mockReturnValue(email.send);
    mailerLite.getMailerLiteClient.mockReturnValue(null);
    gigs.gigSenderStore.mockReturnValue(undefined);
    jobs.runDailyJobs.mockResolvedValue(SUMMARY);
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("runs the daily jobs for a request with the secret and answers with the summary", async () => {
    const before = Date.now();

    const response = await POST(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SUMMARY);
    expect(createMembershipStore).toHaveBeenCalledExactlyOnceWith(admin.client);
    expect(createFormerMemberStore).toHaveBeenCalledExactlyOnceWith(admin.client);
    expect(createListingStore).toHaveBeenCalledExactlyOnceWith(admin.client);
    expect(jobs.runDailyJobs).toHaveBeenCalledOnce();
    const [options] = jobs.runDailyJobs.mock.calls[0];
    expect(options).toMatchObject({
      store: store.store,
      formerMembers: store.formerMembers,
      listings: store.listings,
      send: email.send,
      siteUrl: "https://ozarkblues.example",
      // Site settings' "Zeffy sends renewal reminders", which the run reads from Sanity itself.
      zeffySendsRenewalReminders: settings.zeffySendsRenewalReminders,
    });
    expect(settings.zeffySendsRenewalReminders).not.toHaveBeenCalled();
    const now = (options.now as Date).getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
    // The scheduled function waits 28 seconds; the last email may take 10 more to send.
    expect(options.deadline - now).toBe(15_000);
    expect(console.info).toHaveBeenCalledWith(`The daily jobs ran: ${JSON.stringify(SUMMARY)}`);
    // No MAILERLITE_API_KEY: the MailerLite group sync is off.
    expect(options.mailerLite).toBeUndefined();
    expect(createMailerLiteStore).not.toHaveBeenCalled();
    // No ZEFFY_API_KEY: the Zeffy reconciliation is off.
    expect(options.zeffy).toBeUndefined();
    // No SANITY_API_WRITE_TOKEN: deleted members' names on gigs wait.
    expect(options.gigSenders).toBeUndefined();
  });

  it("takes deleted members' names off their gigs once the website can write to Sanity", async () => {
    gigs.gigSenderStore.mockReturnValue(gigs.store);

    const response = await POST(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(gigs.gigSenderStore).toHaveBeenCalledOnce();
    const [options] = jobs.runDailyJobs.mock.calls[0];
    expect(options.gigSenders).toBe(gigs.store);
  });

  it("reconciles the Zeffy payments once ZEFFY_API_KEY is set, its requests stopping at its share", async () => {
    zeffy.zeffyReconciliationJob.mockReturnValueOnce(zeffy.job);
    const before = Date.now();

    const response = await POST(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    const [options] = jobs.runDailyJobs.mock.calls[0];
    expect(options.zeffy).toBe(zeffy.job);
    const [deadline] = zeffy.zeffyReconciliationJob.mock.calls[0];
    expect(deadline).toBeGreaterThanOrEqual(before + 5_000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 5_000);
  });

  it("syncs the MailerLite groups too once MAILERLITE_API_KEY is set", async () => {
    mailerLite.getMailerLiteClient.mockReturnValue(mailerLite.client);

    const response = await POST(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(createMailerLiteStore).toHaveBeenCalledExactlyOnceWith(admin.client);
    const [options] = jobs.runDailyJobs.mock.calls[0];
    expect(options.mailerLite).toEqual({ client: mailerLite.client, store: mailerLite.store });
  });

  it("talks to the end-to-end tests' MailerLite stand-in when they set one, never to MailerLite", async () => {
    // Playwright gives every app server the stand-in's key and address (playwright.config.ts).
    vi.stubEnv("MAILERLITE_API_KEY", "test-api-key");
    vi.stubEnv("MAILERLITE_API_URL_STAND_IN", "http://127.0.0.1:3999");
    const actual =
      await vi.importActual<typeof import("@/lib/mailerlite/client")>("@/lib/mailerlite/client");
    mailerLite.getMailerLiteClient.mockImplementationOnce(actual.getMailerLiteClient);
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ data: [] }));
    vi.stubGlobal("fetch", fetch);

    await POST(cronRequest(`Bearer ${SECRET}`));
    const [options] = jobs.runDailyJobs.mock.calls[0];
    await options.mailerLite.client.listGroups();

    expect(new URL(String(fetch.mock.calls[0][0])).origin).toBe("http://127.0.0.1:3999");
    vi.unstubAllGlobals();
  });

  it.each([
    ["no Authorization header", undefined],
    ["a wrong secret", "Bearer not-the-secret"],
    ["the secret without Bearer", SECRET],
    ["the secret with more after it", `Bearer ${SECRET}x`],
    ["the secret's start only", `Bearer ${SECRET.slice(0, 10)}`],
    ["another scheme", `Basic ${SECRET}`],
  ])("refuses a request with %s and runs nothing", async (_case, authorization) => {
    const response = await POST(cronRequest(authorization));

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(jobs.runDailyJobs).not.toHaveBeenCalled();
  });

  it("is off, whatever the request says, while CRON_SECRET isn't set", async () => {
    vi.stubEnv("CRON_SECRET", "");

    const response = await POST(cronRequest("Bearer "));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "The daily jobs are off: CRON_SECRET isn't set.",
    });
    expect(jobs.runDailyJobs).not.toHaveBeenCalled();
  });

  it("answers 500 with the summary when something in the run failed", async () => {
    const failed = { ...SUMMARY, errors: ["Updating the membership statuses failed: timeout"] };
    jobs.runDailyJobs.mockResolvedValue(failed);

    const response = await POST(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(failed);
    expect(console.error).toHaveBeenCalledWith(
      `The daily jobs ran with errors: ${JSON.stringify(failed)}`,
    );
  });

  const SITE_URL_MISSING =
    "SITE_URL isn't set: links in emails need the site's address, such as https://<Society domain>.";
  const SITE_URL_INVALID = "SITE_URL must be the site's address, such as https://<Society domain>.";

  it.each([
    ["missing", undefined, SITE_URL_MISSING],
    ["not an address", "ozarkblues.example", SITE_URL_INVALID],
    ["not a web address", "ftp://ozarkblues.example", SITE_URL_INVALID],
  ])("doesn't start when SITE_URL is %s", async (_case, siteUrl, problem) => {
    vi.stubEnv("SITE_URL", siteUrl);

    const response = await POST(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: `The daily jobs couldn't start: ${problem}` });
    expect(jobs.runDailyJobs).not.toHaveBeenCalled();
  });

  it("doesn't start when email isn't set up", async () => {
    email.getEmailSender.mockImplementation(() => {
      throw new Error("Email isn't set up: set RESEND_API_KEY.");
    });

    const response = await POST(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "The daily jobs couldn't start: Email isn't set up: set RESEND_API_KEY.",
    });
    expect(jobs.runDailyJobs).not.toHaveBeenCalled();
  });
});
