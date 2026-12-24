// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BOARD_BENEFITS } from "@/sanity/schemas/board-benefits";

const mocks = vi.hoisted(() => ({ isConfigured: true, fetch: vi.fn() }));
// next-sanity/live only runs in React Server Components (see sanity/live.test.ts).
vi.mock("../live", () => ({ client: { fetch: mocks.fetch } }));
vi.mock("../env", () => ({
  get isConfigured() {
    return mocks.isConfigured;
  },
}));

const { LEVEL_BENEFITS_QUERY, levelBenefits } = await import("./level-benefits");

const SITE_SETTINGS = {
  _id: "siteSettings",
  _type: "siteSettings",
  membershipBenefits: BOARD_BENEFITS,
};

async function runQuery(level: string) {
  return (
    await evaluate(parse(LEVEL_BENEFITS_QUERY), { dataset: [SITE_SETTINGS], params: { level } })
  ).get();
}

beforeEach(() => {
  mocks.isConfigured = true;
  mocks.fetch.mockReset();
});

describe("LEVEL_BENEFITS_QUERY", () => {
  it("gives a level's rows of the benefits table, in its order", async () => {
    for (const level of ["individual", "band", "business", "sponsor"]) {
      expect(await runQuery(level)).toEqual(
        BOARD_BENEFITS.filter((row) => (row.levels as readonly string[]).includes(level)).map(
          (row) => row.benefit,
        ),
      );
    }
  });
});

describe("levelBenefits", () => {
  it("reads published content without preview markers", async () => {
    mocks.fetch.mockResolvedValue(["Post in the classifieds", "", 42, "Monthly newsletter"]);
    expect(await levelBenefits("band")).toEqual(["Post in the classifieds", "Monthly newsletter"]);
    expect(mocks.fetch).toHaveBeenCalledWith(
      LEVEL_BENEFITS_QUERY,
      { level: "band" },
      { perspective: "published", stega: false },
    );
  });

  it("has none to give while Sanity isn't set up, or the table is missing", async () => {
    mocks.fetch.mockResolvedValue(null);
    expect(await levelBenefits("band")).toEqual([]);
    mocks.isConfigured = false;
    expect(await levelBenefits("band")).toEqual([]);
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });
});
