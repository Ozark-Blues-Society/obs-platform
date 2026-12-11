/**
 * Site settings for the e2e stand-in for Sanity (../support/sanity-stand-in.mts), for My Account
 * (backlog M-8): a few rows of the benefits table and two member perk codes, one for every level
 * and one for Sponsor members only. Each code is a marker, so a test can check that no response
 * reaches someone who may not see it. The Join page (M-4) shows the same benefits, and links to a
 * made-up Zeffy membership form and a made-up sponsor form (decision 0026), which no test ever
 * reaches. The home page (P-1) shows its own words and photo.
 *
 * The volunteer coordinator's address is made up too: the volunteer form on About & Volunteer
 * (backlog P-5) emails each sign-up there, and Mailpit catches it.
 *
 * Only the home page's, the membership and the volunteer fields are filled in: no footer text,
 * social links or menu links, so the header and footer stay the built-in ones that other tests
 * expect.
 */

/** The home page's words, and its photo's file on Sanity's image CDN (which tests refuse). */
export const HOME_PAGE = {
  eyebrow: "E2E since the first jam",
  headline: "E2E blues in the hills, every week.",
  intro: "E2E shows, jams and workshops all year.",
  membershipText: "E2E discounts and members-only socials.",
  photo: "image-e2eHomePhoto1-1600x900-jpg",
} as const;

/** The perk code for every level: only active members may get it. */
export const MEMBER_PERK_CODE = "E2E-MEMBER-PERK-5B1E";
/** The perk code for Sponsor members: only active Sponsor members may get it. */
export const SPONSOR_PERK_CODE = "E2E-SPONSOR-PERK-9C4A";

/** The Zeffy membership form's address: made up, and the Join page's tests keep Zeffy offline. */
export const MEMBERSHIP_FORM_URL = "https://www.zeffy.com/en-US/ticketing/e2e-membership-form";
/** The sponsors' Zeffy form, for the Sponsor card: made up too. */
export const SPONSOR_FORM_URL = "https://www.zeffy.com/en-US/ticketing/e2e-sponsor-form";

/** Where the volunteer form sends each sign-up: made up, and only ever reaches Mailpit. */
export const VOLUNTEER_COORDINATOR = "e2e-volunteer-coordinator@example.com";

const ALL_LEVELS = ["individual", "band", "business", "sponsor"];

/** The benefits in the settings below, each with the levels that get it. */
export const BENEFITS = [
  { text: "Post in the classifieds", levels: ALL_LEVELS },
  { text: "10% off paid Society events and other paid items", levels: ["sponsor"] },
  { text: "Venue directory: booking contacts", levels: ["band", "business", "sponsor"] },
];

export const SITE_SETTINGS_DOCUMENTS = [
  {
    _id: "siteSettings",
    _type: "siteSettings",
    _updatedAt: "2026-11-27T12:00:00Z",
    homeEyebrow: HOME_PAGE.eyebrow,
    homeHeadline: HOME_PAGE.headline,
    homeIntro: HOME_PAGE.intro,
    homePhoto: { _type: "image", asset: { _type: "reference", _ref: HOME_PAGE.photo } },
    homeMembershipText: HOME_PAGE.membershipText,
    membershipBenefits: BENEFITS.map(({ text, levels }, i) => ({
      _type: "benefit",
      _key: `benefit-${i}`,
      benefit: text,
      levels,
    })),
    membershipFormUrl: MEMBERSHIP_FORM_URL,
    volunteerCoordinatorEmail: VOLUNTEER_COORDINATOR,
    perkCodes: [
      {
        _type: "perkCode",
        _key: "member",
        label: "Member discount code",
        code: MEMBER_PERK_CODE,
        details: "15% off Society merchandise at the merch table (not bulk orders).",
        levels: ALL_LEVELS,
      },
      {
        _type: "perkCode",
        _key: "sponsor",
        label: "Sponsor discount code",
        code: SPONSOR_PERK_CODE,
        details: "10% off paid Society events and other paid items.",
        levels: ["sponsor"],
      },
    ],
    sponsorFormUrl: SPONSOR_FORM_URL,
  },
];
