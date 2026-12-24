// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ isConfigured: true, fetch: vi.fn() }));
// next-sanity/live only runs in React Server Components (see sanity/live.test.ts).
vi.mock("../live", () => ({ client: { fetch: mocks.fetch } }));
vi.mock("../env", () => ({
  get isConfigured() {
    return mocks.isConfigured;
  },
}));

const { SETTING_TIMEOUT_MS, ZEFFY_SENDS_RENEWAL_REMINDERS_QUERY, zeffySendsRenewalReminders } =
  await import("./renewal-reminders");

async function runQuery(dataset: object[]) {
  return (await evaluate(parse(ZEFFY_SENDS_RENEWAL_REMINDERS_QUERY), { dataset })).get();
}

beforeEach(() => {
  mocks.isConfigured = true;
  mocks.fetch.mockReset();
});

describe("ZEFFY_SENDS_RENEWAL_REMINDERS_QUERY", () => {
  it("gives Site settings' value, and null when it was never set", async () => {
    const settings = { _id: "siteSettings", _type: "siteSettings" };
    expect(await runQuery([{ ...settings, zeffySendsRenewalReminders: true }])).toBe(true);
    expect(await runQuery([{ ...settings, zeffySendsRenewalReminders: false }])).toBe(false);
    expect(await runQuery([settings])).toBeNull();
    expect(await runQuery([])).toBeNull();
  });

  it("reads the published Site settings, not an editor's unpublished draft", async () => {
    expect(
      await runQuery([
        { _id: "siteSettings", _type: "siteSettings", zeffySendsRenewalReminders: false },
        { _id: "drafts.siteSettings", _type: "siteSettings", zeffySendsRenewalReminders: true },
      ]),
    ).toBe(false);
  });
});

describe("zeffySendsRenewalReminders", () => {
  it("asks Sanity's API for the published setting, without preview markers, and waits 3 seconds at most", async () => {
    mocks.fetch.mockResolvedValue(true);

    expect(await zeffySendsRenewalReminders()).toBe(true);
    expect(SETTING_TIMEOUT_MS).toBe(3_000);
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      ZEFFY_SENDS_RENEWAL_REMINDERS_QUERY,
      {},
      { perspective: "published", stega: false, useCdn: false, timeout: SETTING_TIMEOUT_MS },
    );
  });

  it("is off unless an editor turned it on: never set, no Site settings, anything but true", async () => {
    for (const value of [false, null, undefined, "true", 1, {}]) {
      mocks.fetch.mockResolvedValueOnce(value);
      expect(await zeffySendsRenewalReminders()).toBe(false);
    }
  });

  it("is off without a Sanity project, and doesn't ask", async () => {
    mocks.isConfigured = false;

    expect(await zeffySendsRenewalReminders()).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("throws when Sanity can't be read, so the daily job knows it doesn't know", async () => {
    mocks.fetch.mockRejectedValue(new Error("Request timed out"));

    await expect(zeffySendsRenewalReminders()).rejects.toThrow("Request timed out");
  });
});
