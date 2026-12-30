// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { describe, expect, it, vi } from "vitest";
import { zeffyForm } from "@/lib/join/zeffy-form";

vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
// next-sanity/live only runs in React Server Components (see ../live.test.ts).
vi.mock("../live", () => ({ sanityFetch: vi.fn(), getDynamicFetchOptions: vi.fn() }));
vi.mock("../env", () => ({ isConfigured: true }));

const { JOIN_PAGE_QUERY, parseJoinPageSettings } = await import("./join-page");

const MEMBERSHIP_FORM = "https://www.zeffy.com/en-US/ticketing/become-a-member";
const SPONSOR_FORM = "https://www.zeffy.com/en-US/ticketing/become-a-sponsor";

describe("the Join page's settings", () => {
  it("read the membership form and the sponsors' own form (decision 0026), and no perk code", async () => {
    const dataset = [
      {
        _id: "siteSettings",
        _type: "siteSettings",
        membershipBenefits: [
          { _key: "b1", benefit: "Post in the classifieds", levels: ["individual", "sponsor"] },
        ],
        membershipFormUrl: MEMBERSHIP_FORM,
        // Zeffy's Share button may add tracking: the page links to the form alone.
        sponsorFormUrl: `${SPONSOR_FORM}?utm_source=share`,
        perkCodes: [{ _key: "p1", label: "Members", code: "PERK-CODE", levels: ["sponsor"] }],
      },
    ];
    const data = await (await evaluate(parse(JOIN_PAGE_QUERY), { dataset })).get();

    expect(parseJoinPageSettings(data)).toEqual({
      benefits: [{ key: "b1", text: "Post in the classifieds", levels: ["individual", "sponsor"] }],
      form: zeffyForm(MEMBERSHIP_FORM),
      sponsorForm: zeffyForm(SPONSOR_FORM),
    });
    expect(parseJoinPageSettings(data).sponsorForm?.url).toBe(SPONSOR_FORM);
    expect(JSON.stringify(data)).not.toContain("PERK-CODE");
  });

  it("counts a benefit saved for Band as Artist's and one for Business as Sponsor's", () => {
    const row = (_key: string, levels: string[]) => ({ _key, benefit: `Benefit ${_key}`, levels });
    expect(
      parseJoinPageSettings({
        membershipBenefits: [
          row("all", ["individual", "band", "business", "sponsor"]),
          row("band", ["band"]),
          row("business", ["business"]),
          row("family", ["family"]),
        ],
      }).benefits.map(({ key, levels }) => [key, levels]),
    ).toEqual([
      ["all", ["individual", "artist", "sponsor"]],
      ["band", ["artist"]],
      ["business", ["sponsor"]],
    ]);
  });

  it("leaves out a form whose address isn't set or isn't a Zeffy form's", () => {
    expect(parseJoinPageSettings({ membershipFormUrl: MEMBERSHIP_FORM })).toEqual({
      benefits: [],
      form: zeffyForm(MEMBERSHIP_FORM),
    });
    expect(
      parseJoinPageSettings({
        membershipFormUrl: "https://example.com/zeffy.com/join",
        sponsorFormUrl: "http://www.zeffy.com/en-US/ticketing/become-a-sponsor",
      }),
    ).toEqual({ benefits: [] });
    expect(parseJoinPageSettings({ sponsorFormUrl: SPONSOR_FORM })).toEqual({
      benefits: [],
      sponsorForm: zeffyForm(SPONSOR_FORM),
    });
  });
});
