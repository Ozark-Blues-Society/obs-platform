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
  DEFAULT_HOME_PAGE,
  HOME_PAGE_QUERY,
  getHomePageSettings,
  loadHomePageSettings,
  parseHomePageSettings,
} = await import("./home-page");
const { HOME_PAGE_TEXT } = await import("../schemas/home-page-text");

/** `text` followed by invisible edit markers, as a preview sends it (@vercel/stega's encoding). */
function withEditMarker(text: string): string {
  const digits = [0x200b, 0x200c, 0x200d, 0xfeff].map((code) => String.fromCharCode(code));
  const bytes = new TextEncoder().encode(JSON.stringify({ origin: "sanity.io", href: "/studio" }));
  const marker = [...bytes]
    .map((byte) => [6, 4, 2, 0].map((shift) => digits[(byte >> shift) & 3]).join(""))
    .join("");
  return `${text}${digits[0].repeat(4)}${marker}`;
}

const PHOTO = "image-Tb9Ew8CXIwaY6R1kjMvI0uRR-1600x900-jpg";

/** Site settings as editors keep them: the home page's fields, and a members-only perk code. */
const SITE_SETTINGS = {
  _id: "siteSettings",
  _type: "siteSettings",
  footerText: "A community nonprofit.",
  homeEyebrow: "Since the first jam",
  homeHeadline: "Blues in the hills, every week.",
  homeIntro: "Shows, jams and workshops.",
  homePhoto: {
    _type: "image",
    asset: { _type: "reference", _ref: PHOTO },
    hotspot: { x: 0.4, y: 0.3, width: 0.5, height: 0.5 },
  },
  homeAboutPage: { _type: "reference", _ref: "page-about" },
  homeMembershipText: "Discounts and members-only socials.",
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

/** The page chosen for the About section. Here it's for members only, which its web address isn't. */
const ABOUT_PAGE = {
  _id: "page-about",
  _type: "page",
  title: "About",
  slug: { _type: "slug", current: "about" },
  visibility: { audience: "members" },
  blocks: [{ _type: "quoteBlock", _key: "q", quote: "MEMBERS-ONLY-WORDS" }],
};

async function runQuery(documents: object[]) {
  return (await evaluate(parse(HOME_PAGE_QUERY), { dataset: documents })).get();
}

describe("HOME_PAGE_QUERY", () => {
  it("reads the home page's fields from Site settings, and nothing members-only", async () => {
    const result = await runQuery([SITE_SETTINGS, ABOUT_PAGE]);
    expect(result).toEqual({
      homeEyebrow: "Since the first jam",
      homeHeadline: "Blues in the hills, every week.",
      homeIntro: "Shows, jams and workshops.",
      // The image's own fields only: crop is null where the editor set none.
      homePhoto: {
        asset: SITE_SETTINGS.homePhoto.asset,
        crop: null,
        hotspot: SITE_SETTINGS.homePhoto.hotspot,
      },
      homeMembershipText: "Discounts and members-only socials.",
      // Only the page's address: the page itself is read through its members-only rules.
      homeAboutSlug: "about",
      footerText: "A community nonprofit.",
    });
    expect(JSON.stringify(result)).not.toContain("BLUES-MBR-26");
    expect(JSON.stringify(result)).not.toContain("MEMBERS-ONLY-WORDS");
  });

  it("finds no address for the About page without one, or before it's published", async () => {
    expect(await runQuery([SITE_SETTINGS])).toMatchObject({ homeAboutSlug: null });
    expect(
      await runQuery([{ ...SITE_SETTINGS, homeAboutPage: undefined }, ABOUT_PAGE]),
    ).toMatchObject({ homeAboutSlug: null });
  });

  it("finds nothing before Site settings exists", async () => {
    expect(await runQuery([])).toBeNull();
  });
});

describe("parseHomePageSettings", () => {
  it("takes the editors' words, photo and About page", async () => {
    expect(parseHomePageSettings(await runQuery([SITE_SETTINGS, ABOUT_PAGE]))).toEqual({
      eyebrow: "Since the first jam",
      headline: "Blues in the hills, every week.",
      intro: "Shows, jams and workshops.",
      // Decoration behind the headline, so it gets no alt text.
      photo: {
        image: {
          asset: { _ref: PHOTO },
          hotspot: { x: 0.4, y: 0.3, width: 0.5, height: 0.5 },
        },
        alt: "",
      },
      aboutSlug: "about",
      aboutSentence: "A community nonprofit.",
      membershipText: "Discounts and members-only socials.",
    });
  });

  it("shows the approved words for every empty field, and no photo or About section without one", () => {
    const approved = {
      eyebrow: HOME_PAGE_TEXT.eyebrow,
      headline: HOME_PAGE_TEXT.headline,
      intro: HOME_PAGE_TEXT.intro,
      membershipText: HOME_PAGE_TEXT.membership,
    };
    expect(DEFAULT_HOME_PAGE).toEqual(approved);
    for (const data of [null, undefined, "settings", [], {}]) {
      expect(parseHomePageSettings(data), JSON.stringify(data)).toEqual(approved);
    }
    expect(
      parseHomePageSettings({
        homeEyebrow: "",
        homeHeadline: "   ",
        // Only edit markers: a field emptied in a preview.
        homeIntro: withEditMarker(""),
        homeAboutSlug: null,
        footerText: " ",
        homeMembershipText: 42,
        // A photo field whose image was removed keeps its hotspot.
        homePhoto: { _type: "image", hotspot: { x: 0.5, y: 0.5, width: 1, height: 1 } },
      }),
    ).toEqual(approved);
  });

  it("keeps the photo decoration, even with alt text from elsewhere", () => {
    // The field has no alt text and the query doesn't ask for any, but the hero hides the photo
    // from screen readers, so an alt would never be read.
    const homePhoto = { ...SITE_SETTINGS.homePhoto, alt: "A crowd at the Tuesday jam" };
    expect(parseHomePageSettings({ homePhoto }).photo?.alt).toBe("");
  });

  it("keeps a preview's edit markers in the words, for click-to-edit", () => {
    const headline = withEditMarker("Blues in the hills.");
    const footerText = withEditMarker("A community nonprofit.");
    expect(parseHomePageSettings({ homeHeadline: headline, footerText })).toMatchObject({
      headline,
      aboutSentence: footerText,
    });
  });

  it("takes them out of the About page's address, which the site looks the page up by", () => {
    expect(parseHomePageSettings({ homeAboutSlug: withEditMarker("about") }).aboutSlug).toBe(
      "about",
    );
  });
});

describe("loadHomePageSettings", () => {
  beforeEach(() => {
    mocks.sanityFetch.mockReset();
    mocks.cacheLife.mockReset();
    mocks.connection.mockClear();
    mocks.isConfigured = true;
  });

  it("asks at request time, in this request's perspective", async () => {
    mocks.getDynamicFetchOptions.mockResolvedValueOnce({ perspective: "drafts", stega: true });
    mocks.sanityFetch.mockResolvedValueOnce({ data: { homeHeadline: "Draft headline" } });

    await expect(loadHomePageSettings()).resolves.toMatchObject({ headline: "Draft headline" });
    expect(mocks.connection).toHaveBeenCalled();
    expect(mocks.sanityFetch).toHaveBeenCalledWith({
      query: HOME_PAGE_QUERY,
      perspective: "drafts",
      stega: true,
    });
  });

  it("shows the approved words without a Sanity project, and for a few minutes if Sanity fails", async () => {
    const options = { perspective: "published", stega: false } as const;
    mocks.isConfigured = false;
    await expect(getHomePageSettings(options)).resolves.toEqual(DEFAULT_HOME_PAGE);
    expect(mocks.sanityFetch).not.toHaveBeenCalled();

    mocks.isConfigured = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.sanityFetch.mockRejectedValueOnce(new Error("Sanity is down"));
    await expect(getHomePageSettings(options)).resolves.toEqual(DEFAULT_HOME_PAGE);
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
