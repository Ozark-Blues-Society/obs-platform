// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { MembershipStanding } from "@/lib/members/membership";
import {
  ARTIST_LISTING_MESSAGES,
  SOCIAL_LINKS_MAX,
  WEB_ADDRESS_MAX_LENGTH,
  artistListingStanding,
  checkArtistListing,
  isFilledIn,
  readArtistListingForm,
  savedMessage,
  shortAddress,
  socialLinkInvalid,
  webAddress,
  type ArtistListingDraft,
  type MyArtistListing,
} from "./artist-listing-state";

const DRAFT: ArtistListingDraft = {
  actName: "The Mavis Crane Band",
  contactEmail: "booking@maviscrane.example",
  contactPhone: "(479) 555-0123",
  website: "www.maviscrane.example",
  socialLinks: "www.facebook.com/maviscrane\ninstagram.com/maviscrane",
};
const draft = (changes: Partial<ArtistListingDraft> = {}): ArtistListingDraft => ({
  ...DRAFT,
  ...changes,
});
/** Only the act name, and whichever contact detail a test needs. */
const only = (changes: Partial<ArtistListingDraft>) =>
  draft({ contactEmail: "", contactPhone: "", website: "", socialLinks: "", ...changes });
const problem = (changes: Partial<ArtistListingDraft>) => {
  const checked = checkArtistListing(draft(changes));
  return "field" in checked ? [checked.field, checked.message] : checked.details;
};

describe("webAddress", () => {
  it("adds https:// to an address without it, and tidies it", () => {
    expect(webAddress("www.maviscrane.example")).toBe("https://www.maviscrane.example/");
    expect(webAddress("maviscrane.example/shows?year=2027")).toBe(
      "https://maviscrane.example/shows?year=2027",
    );
    expect(webAddress("maviscrane.example:8080")).toBe("https://maviscrane.example:8080/");
    expect(webAddress("HTTPS://Maviscrane.Example")).toBe("https://maviscrane.example/");
  });

  it("keeps http, which some small sites still are", () => {
    expect(webAddress("http://maviscrane.example/")).toBe("http://maviscrane.example/");
  });

  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(document.domain)",
    "data:text/html,hello",
    "mailto:booking@maviscrane.example",
    "ftp://maviscrane.example",
    "booking@maviscrane.example",
    "https://facebook.com@evil.example/",
    "@maviscrane",
    "maviscrane",
    "https://maviscrane",
    "maviscrane.example band",
    "https://",
    "",
  ])("turns away %j", (text) => {
    expect(webAddress(text)).toBeNull();
  });
});

describe("shortAddress", () => {
  it("leaves out what every address has", () => {
    expect(shortAddress("https://www.facebook.com/maviscrane/")).toBe("facebook.com/maviscrane");
    expect(shortAddress("http://maviscrane.example/")).toBe("maviscrane.example");
  });
});

describe("checkArtistListing", () => {
  it("tidies what the artist typed, and writes web addresses out in full", () => {
    const checked = checkArtistListing(
      draft({
        actName: "  The  Mavis\tCrane Band ",
        contactEmail: " booking@maviscrane.example ",
        socialLinks: "\r\n www.facebook.com/maviscrane \r\n\r\ninstagram.com/maviscrane\r\n",
      }),
    );
    expect(checked).toEqual({
      details: {
        actName: "The Mavis Crane Band",
        contactEmail: "booking@maviscrane.example",
        contactPhone: "(479) 555-0123",
        website: "https://www.maviscrane.example/",
        socialLinks: ["https://www.facebook.com/maviscrane", "https://instagram.com/maviscrane"],
      },
    });
  });

  it("needs an act name of up to 100 characters", () => {
    expect(problem({ actName: " " })).toEqual(["actName", ARTIST_LISTING_MESSAGES.actNameMissing]);
    expect(problem({ actName: undefined })).toEqual([
      "actName",
      ARTIST_LISTING_MESSAGES.actNameMissing,
    ]);
    expect(problem({ actName: "🎸".repeat(100) })).toMatchObject({ actName: "🎸".repeat(100) });
    expect(problem({ actName: "a".repeat(101) })).toEqual([
      "actName",
      ARTIST_LISTING_MESSAGES.actNameTooLong,
    ]);
  });

  it("needs at least one way to reach the act, and any one will do", () => {
    expect(problem(only({}))).toEqual(["contactEmail", ARTIST_LISTING_MESSAGES.contactMissing]);
    expect(problem(only({ contactEmail: "booking@maviscrane.example" }))).toMatchObject({
      contactEmail: "booking@maviscrane.example",
      contactPhone: null,
      website: null,
      socialLinks: [],
    });
    expect(problem(only({ contactPhone: "479 555 0123" }))).toMatchObject({
      contactPhone: "479 555 0123",
    });
    expect(problem(only({ website: "maviscrane.example" }))).toMatchObject({
      website: "https://maviscrane.example/",
    });
    expect(problem(only({ socialLinks: "instagram.com/maviscrane" }))).toMatchObject({
      socialLinks: ["https://instagram.com/maviscrane"],
    });
  });

  it("says what's wrong with each way to reach the act", () => {
    expect(problem({ contactEmail: "booking@maviscrane" })).toEqual([
      "contactEmail",
      ARTIST_LISTING_MESSAGES.emailInvalid,
    ]);
    expect(problem({ contactPhone: "555-0123" })).toEqual([
      "contactPhone",
      ARTIST_LISTING_MESSAGES.phoneInvalid,
    ]);
    expect(problem({ contactPhone: `(479) 555-0123 ext. ${"1".repeat(30)}` })).toEqual([
      "contactPhone",
      ARTIST_LISTING_MESSAGES.phoneTooLong,
    ]);
    expect(problem({ website: "maviscrane" })).toEqual([
      "website",
      ARTIST_LISTING_MESSAGES.websiteInvalid,
    ]);
    const long = `maviscrane.example/${"a".repeat(WEB_ADDRESS_MAX_LENGTH)}`;
    expect(problem({ website: long })).toEqual(["website", ARTIST_LISTING_MESSAGES.addressTooLong]);
    expect(problem({ socialLinks: long })).toEqual([
      "socialLinks",
      ARTIST_LISTING_MESSAGES.addressTooLong,
    ]);
  });

  it("names the social link that isn't a web address, shortened when it's long", () => {
    expect(problem({ socialLinks: "instagram.com/maviscrane\n@maviscrane" })).toEqual([
      "socialLinks",
      "“@maviscrane” isn't a web address. Put one on each line, such as www.facebook.com/yourband.",
    ]);
    expect(socialLinkInvalid("x".repeat(200))).toContain(`“${"x".repeat(60)}…”`);
  });

  it("takes up to 5 social links, which always fit the database", () => {
    const longest = `maviscrane.example/${"a".repeat(WEB_ADDRESS_MAX_LENGTH - 27)}`;
    const checked = checkArtistListing(
      draft({ socialLinks: Array(SOCIAL_LINKS_MAX).fill(longest).join("\n") }),
    );
    const links = "details" in checked ? checked.details.socialLinks : [];
    expect(links.map((link) => link.length)).toEqual(Array(5).fill(WEB_ADDRESS_MAX_LENGTH));
    // The artist_listings table keeps up to 1,500 characters of them, one on each line.
    expect(links.join("\n").length).toBeLessThanOrEqual(1500);
    expect(problem({ socialLinks: Array(6).fill("instagram.com/maviscrane").join("\n") })).toEqual([
      "socialLinks",
      ARTIST_LISTING_MESSAGES.socialLinksTooMany,
    ]);
  });
});

describe("readArtistListingForm", () => {
  it("reads the form's text fields and nothing else", () => {
    const form = new FormData();
    form.set("actName", "The Mavis Crane Band");
    form.set("optedOut", "true");
    expect(readArtistListingForm(form)).toEqual({
      actName: "The Mavis Crane Band",
      contactEmail: null,
      contactPhone: null,
      website: null,
      socialLinks: null,
    });
  });
});

const LISTING: MyArtistListing = {
  actName: "The Mavis Crane Band",
  photoPath: null,
  contactEmail: "booking@maviscrane.example",
  contactPhone: null,
  website: null,
  socialLinks: [],
  optedOut: false,
  hidden: false,
};
const listing = (changes: Partial<MyArtistListing> = {}): MyArtistListing => ({
  ...LISTING,
  ...changes,
});

const active = (level: "artist" | "individual"): MembershipStanding => ({
  kind: "active",
  level,
  expiresAt: "2027-12-30T06:00:00Z",
  autoRenew: false,
  endsSoon: false,
});
const LAPSED: MembershipStanding = {
  kind: "lapsed",
  level: "artist",
  expiresAt: "2026-12-01T06:00:00Z",
  autoRenew: false,
};

describe("isFilledIn", () => {
  it("needs an act name and at least one way to reach the act", () => {
    expect(isFilledIn(listing())).toBe(true);
    expect(isFilledIn(listing({ actName: null }))).toBe(false);
    expect(isFilledIn(listing({ contactEmail: null }))).toBe(false);
    expect(isFilledIn(listing({ contactEmail: null, socialLinks: ["https://x.example/"] }))).toBe(
      true,
    );
  });
});

describe("artistListingStanding", () => {
  it("is public for an active Artist who filled it in and didn't opt out", () => {
    expect(artistListingStanding(listing(), active("artist"))).toBe("public");
  });

  it("is empty for an active Artist without a listing, or without the details", () => {
    expect(artistListingStanding(null, active("artist"))).toBe("empty");
    expect(artistListingStanding(listing({ actName: null }), active("artist"))).toBe("empty");
  });

  it("says the artist opted out, whatever their membership is", () => {
    const optedOut = listing({ optedOut: true });
    expect(artistListingStanding(optedOut, active("artist"))).toBe("opted-out");
    expect(artistListingStanding(optedOut, LAPSED)).toBe("opted-out");
    expect(
      artistListingStanding(listing({ optedOut: true, actName: null }), active("artist")),
    ).toBe("opted-out");
  });

  it("says an administrator hid it before anything else", () => {
    expect(artistListingStanding(listing({ hidden: true, optedOut: true }), LAPSED)).toBe("hidden");
  });

  it("tells a former Artist why it isn't shown", () => {
    expect(artistListingStanding(listing(), LAPSED)).toBe("ended");
    expect(artistListingStanding(listing(), active("individual"))).toBe("other-level");
  });

  it("is nothing for a member who isn't an Artist and never filled one in", () => {
    expect(artistListingStanding(null, active("individual"))).toBeNull();
    expect(artistListingStanding(null, LAPSED)).toBeNull();
    expect(artistListingStanding(null, { kind: "none" })).toBeNull();
    expect(artistListingStanding(listing({ actName: null, optedOut: true }), LAPSED)).toBeNull();
  });
});

describe("savedMessage", () => {
  it("says where the listing stands now it's saved", () => {
    expect(savedMessage({ optedOut: false, hidden: false })).toMatch(/is in the Artist Directory/);
    expect(savedMessage({ optedOut: true, hidden: false })).toMatch(/You've opted out/);
    expect(savedMessage({ optedOut: true, hidden: true })).toMatch(/administrator has hidden/);
  });
});
