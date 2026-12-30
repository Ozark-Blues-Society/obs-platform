// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sanityFetch: vi.fn(),
  getDynamicFetchOptions: vi.fn(async () => ({ perspective: "published", stega: false })),
  cacheLife: vi.fn(),
  connection: vi.fn(async () => {}),
  isConfigured: true,
}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife }));
vi.mock("next/server", () => ({ connection: mocks.connection }));
// next-sanity/live only runs in React Server Components (see ../live.test.ts).
vi.mock("../live", () => ({
  sanityFetch: mocks.sanityFetch,
  getDynamicFetchOptions: mocks.getDynamicFetchOptions,
}));
vi.mock("../env", () => ({
  get isConfigured() {
    return mocks.isConfigured;
  },
}));

const {
  DEFAULT_DONATE_PAGE,
  DONATE_PAGE_QUERY,
  getDonatePageSettings,
  loadDonatePageSettings,
  parseDonatePageSettings,
} = await import("./donate-page");
const { DONATE_PAGE_TEXT } = await import("../schemas/donate-page-text");

/** `text` followed by invisible edit markers, as a preview sends it (@vercel/stega's encoding). */
function withEditMarker(text: string): string {
  const digits = [0x200b, 0x200c, 0x200d, 0xfeff].map((code) => String.fromCharCode(code));
  const bytes = new TextEncoder().encode(JSON.stringify({ origin: "sanity.io", href: "/studio" }));
  const marker = [...bytes]
    .map((byte) => [6, 4, 2, 0].map((shift) => digits[(byte >> shift) & 3]).join(""))
    .join("");
  return `${text}${digits[0].repeat(4)}${marker}`;
}

const DONATION_FORM = "https://www.zeffy.com/en-US/donation-form/give-to-the-blues";
const PAYPAL_LINK = "https://www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH";

/** "$100 covers a month of free jams", as a bulleted list item with a bold amount. */
const IMPACT = [
  {
    _type: "block",
    _key: "d1",
    style: "normal",
    listItem: "bullet",
    level: 1,
    markDefs: [],
    children: [
      { _type: "span", _key: "s1", text: "$100", marks: ["strong"] },
      { _type: "span", _key: "s2", text: " covers a month of free jams", marks: [] },
    ],
  },
];

/** Site settings as editors keep them: the Donate page's fields, and a members-only perk code. */
const SITE_SETTINGS = {
  _id: "siteSettings",
  _type: "siteSettings",
  homeHeadline: "Blues in the hills, every week.",
  donateIntro: "Your gift keeps the Thursday jams free.",
  donateImpact: IMPACT,
  donationFormUrl: DONATION_FORM,
  paypalDonationUrl: PAYPAL_LINK,
  perkCodes: [
    {
      _type: "perkCode",
      _key: "member",
      label: "Member discount code",
      code: "BLUES-MBR-26",
      levels: ["individual"],
    },
  ],
};

async function runQuery(documents: object[]) {
  return (await evaluate(parse(DONATE_PAGE_QUERY), { dataset: documents })).get();
}

describe("DONATE_PAGE_QUERY", () => {
  it("reads the Donate page's fields from Site settings, and nothing members-only", async () => {
    const result = await runQuery([SITE_SETTINGS]);
    expect(result).toEqual({
      donateIntro: "Your gift keeps the Thursday jams free.",
      donateImpact: IMPACT,
      donationFormUrl: DONATION_FORM,
      paypalDonationUrl: PAYPAL_LINK,
    });
    expect(JSON.stringify(result)).not.toContain("BLUES-MBR-26");
  });

  it("finds nothing before Site settings exists", async () => {
    expect(await runQuery([])).toBeNull();
  });
});

describe("parseDonatePageSettings", () => {
  it("takes the editors' words, the donation form, embedded from its parts, and the PayPal link", async () => {
    expect(parseDonatePageSettings(await runQuery([SITE_SETTINGS]))).toEqual({
      intro: "Your gift keeps the Thursday jams free.",
      impact: IMPACT,
      form: {
        url: DONATION_FORM,
        embedUrl: "https://www.zeffy.com/embed/donation-form/give-to-the-blues",
      },
      paypalUrl: PAYPAL_LINK,
    });
  });

  it("shows the built-in sentence and no impact copy, form or PayPal link for empty fields", () => {
    expect(DEFAULT_DONATE_PAGE).toEqual({ intro: DONATE_PAGE_TEXT.intro, impact: [] });
    for (const data of [null, undefined, "settings", [], {}]) {
      expect(parseDonatePageSettings(data), JSON.stringify(data)).toEqual(DEFAULT_DONATE_PAGE);
    }
    expect(
      parseDonatePageSettings({
        // Only edit markers: a field emptied in a preview.
        donateIntro: withEditMarker(""),
        donateImpact: [],
        donationFormUrl: "",
        paypalDonationUrl: "",
      }),
    ).toEqual(DEFAULT_DONATE_PAGE);
    expect(
      parseDonatePageSettings({
        donateIntro: "   ",
        donateImpact: "text",
        donationFormUrl: 42,
        paypalDonationUrl: 42,
      }),
    ).toEqual(DEFAULT_DONATE_PAGE);
  });

  it("leaves out anything in the impact copy that isn't an object", () => {
    expect(parseDonatePageSettings({ donateImpact: [null, "text", 42, ...IMPACT] }).impact).toEqual(
      IMPACT,
    );
  });

  it("shows no form for an address that isn't a Zeffy form's", () => {
    for (const donationFormUrl of [
      "https://example.com/donate",
      "http://www.zeffy.com/en-US/donation-form/give-to-the-blues",
      "javascript:alert(1)//https://www.zeffy.com/en-US/donation-form/x",
      "https://www.zeffy.com/login",
    ]) {
      expect(parseDonatePageSettings({ donationFormUrl }).form, donationFormUrl).toBeUndefined();
    }
  });

  it("shows no PayPal link for an address that isn't on PayPal", () => {
    for (const paypalDonationUrl of [
      "https://example.com/donate",
      "http://www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "javascript:alert(1)//https://www.paypal.com/donate/",
      DONATION_FORM,
    ]) {
      expect(
        parseDonatePageSettings({ paypalDonationUrl }).paypalUrl,
        paypalDonationUrl,
      ).toBeUndefined();
    }
  });

  it("acts on both addresses without a preview's edit markers, and keeps them in the words", () => {
    const intro = withEditMarker("Your gift keeps the jams free.");
    expect(
      parseDonatePageSettings({
        donateIntro: intro,
        donationFormUrl: withEditMarker(DONATION_FORM),
        paypalDonationUrl: withEditMarker(PAYPAL_LINK),
      }),
    ).toEqual({
      intro,
      impact: [],
      form: {
        url: DONATION_FORM,
        embedUrl: "https://www.zeffy.com/embed/donation-form/give-to-the-blues",
      },
      paypalUrl: PAYPAL_LINK,
    });
  });
});

describe("loadDonatePageSettings", () => {
  beforeEach(() => {
    mocks.sanityFetch.mockReset();
    mocks.cacheLife.mockReset();
    mocks.connection.mockClear();
    mocks.isConfigured = true;
  });

  it("asks at request time, in this request's perspective", async () => {
    mocks.getDynamicFetchOptions.mockResolvedValueOnce({ perspective: "drafts", stega: true });
    mocks.sanityFetch.mockResolvedValueOnce({ data: { donateIntro: "Draft sentence" } });

    await expect(loadDonatePageSettings()).resolves.toMatchObject({ intro: "Draft sentence" });
    expect(mocks.connection).toHaveBeenCalled();
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: DONATE_PAGE_QUERY,
      perspective: "drafts",
      stega: true,
    });
  });

  it("shows the placeholders without a Sanity project", async () => {
    mocks.isConfigured = false;
    await expect(
      getDonatePageSettings({ perspective: "published", stega: false }),
    ).resolves.toEqual(DEFAULT_DONATE_PAGE);
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });

  it("says the form can't be shown, for a few minutes, if Sanity fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.sanityFetch.mockRejectedValueOnce(new Error("Sanity is down"));
    await expect(
      getDonatePageSettings({ perspective: "published", stega: false }),
    ).resolves.toEqual({ ...DEFAULT_DONATE_PAGE, unavailable: true });
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
