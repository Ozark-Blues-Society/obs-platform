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

const { MAILING_ADDRESS_QUERY, loadMailingAddress } = await import("./mailing-address");

async function runQuery(dataset: object[]) {
  return (await evaluate(parse(MAILING_ADDRESS_QUERY), { dataset })).get();
}

beforeEach(() => {
  mocks.isConfigured = true;
  mocks.fetch.mockReset();
});

describe("MAILING_ADDRESS_QUERY", () => {
  it("gives the published Site settings' address, not an editor's unpublished draft", async () => {
    const settings = { _id: "siteSettings", _type: "siteSettings" };
    expect(await runQuery([{ ...settings, mailingAddress: "PO Box 0000" }])).toBe("PO Box 0000");
    expect(
      await runQuery([
        { ...settings, mailingAddress: "PO Box 0000" },
        { ...settings, _id: "drafts.siteSettings", mailingAddress: "PO Box 1111" },
      ]),
    ).toBe("PO Box 0000");
    expect(await runQuery([settings])).toBeNull();
    expect(await runQuery([])).toBeNull();
  });
});

describe("loadMailingAddress", () => {
  it("asks Sanity's API, not its cached CDN, for the published address, without preview markers", async () => {
    mocks.fetch.mockResolvedValue(" PO Box 0000\nExample Town, AR 00000\n");

    expect(await loadMailingAddress()).toBe("PO Box 0000\nExample Town, AR 00000");
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      MAILING_ADDRESS_QUERY,
      {},
      { perspective: "published", stega: false, useCdn: false },
    );
  });

  it("is null while there's no address: never set, no Site settings, blank or not text", async () => {
    for (const value of [null, undefined, "", " \n ", 42, {}]) {
      mocks.fetch.mockResolvedValueOnce(value);
      expect(await loadMailingAddress(), String(value)).toBeNull();
    }
  });

  it("is null without a Sanity project, and doesn't ask", async () => {
    mocks.isConfigured = false;

    expect(await loadMailingAddress()).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("lets a failed read fail, so the page says the digest can't be made", async () => {
    mocks.fetch.mockRejectedValue(new Error("Sanity is down"));

    await expect(loadMailingAddress()).rejects.toThrow("Sanity is down");
  });
});
