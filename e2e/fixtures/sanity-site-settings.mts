/**
 * Site settings for the e2e stand-in for Sanity (../support/sanity-stand-in.mts), for My Account
 * (backlog M-8): a few rows of the benefits table and two member perk codes, one for every level
 * and one for Sponsor members only. Each code is a marker, so a test can check that no response
 * reaches someone who may not see it. The Join page (M-4) shows the same benefits, and links to a
 * made-up Zeffy membership form and a made-up sponsor form (decision 0026), which no test ever
 * reaches. The home page (P-1) shows its own words and photo, and in its About section the first
 * text and photo of About & Volunteer (ABOUT_PAGE in ./sanity-content.mts).
 *
 * The volunteer coordinator's address is made up too: the volunteer form on About & Volunteer
 * (backlog P-5) emails each sign-up there, and Mailpit catches it. So is the Zeffy donation form's,
 * which the Donate page (P-6) embeds beside its own words: its test answers it with a stand-in page.
 * And so is the PayPal donation link under the form (decision 0041), which no test opens.
 *
 * Only the home page's, the membership, the Donate page's and the volunteer fields are filled in: no
 * footer text, social links or menu links, so the header and footer stay the built-in ones that
 * other tests expect. A draft, which only previews show, adds the footer's contact details (below).
 */

/** The home page's words, and its photo's file on Sanity's image CDN (which tests refuse). */
export const HOME_PAGE = {
  eyebrow: "E2E since the first jam",
  // As long as the Society's own words, so that on a computer they reach the photo beside them.
  headline: "E2E blues in the hills, local players, and the people who keep it alive.",
  intro:
    "E2E shows, jams, workshops, and a home for musicians. Become a member and get discounts, members-only events, and first word on everything we do.",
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

/**
 * A web address too long for a phone's line, as editors might paste one. It has only letters and
 * dots, where a line can't break, so the page has to break it to keep it on the screen.
 */
const LONG_ADDRESS = "e2e.ozarkbluessocietyannualreportsandreceipts.example.org";

/**
 * The Donate page's words: the sentence under its title, and its impact copy (a paragraph, a
 * bulleted list whose amounts are bold, and a link). Both hold the long web address.
 */
export const DONATE_PAGE = {
  intro: `E2E gifts keep the Thursday jams free; see ${LONG_ADDRESS}`,
  impactText: "E2E every dollar stays in the hills.",
  impactItems: [
    { amount: "$40", text: " pays for an E2E jam night" },
    { amount: "$90", text: " buys an E2E student a harmonica" },
  ],
  reportText: "E2E yearly reports: ",
  reportLink: { text: LONG_ADDRESS, href: `https://${LONG_ADDRESS}/` },
} as const;

/** The Zeffy donation form's address, made up, and its embed's, which the Donate page frames. */
export const DONATION_FORM_URL = "https://www.zeffy.com/en-US/donation-form/e2e-donation-form";
export const DONATION_FORM_EMBED_URL =
  "https://www.zeffy.com/embed/donation-form/e2e-donation-form";

/** The Society's donation link on PayPal, made up too: the Donate page links to it. */
export const PAYPAL_DONATION_URL = "https://www.paypal.com/donate/?hosted_button_id=E2EDONATEBTN1";

const ALL_LEVELS = ["individual", "artist", "sponsor"];

/** The benefits in the settings below, each with the levels that get it. */
export const BENEFITS = [
  { text: "Post in the classifieds", levels: ALL_LEVELS },
  { text: "10% off paid Society events and other paid items", levels: ["sponsor"] },
  { text: "Listing in the public Artist Directory", levels: ["artist"] },
];

/**
 * The footer's contact details, in the draft below. The email address is too long for a phone's
 * line, and a line can't break inside it: it has only letters, dots and an @.
 */
export const CONTACT_DETAILS = {
  email: "e2e.membershipandeventquestions@ozarkbluessociety.example",
  phone: "(479) 555-0100",
  mailingAddress: "E2E PO Box 0000\nFayetteville, AR",
} as const;

export const SITE_SETTINGS_DOCUMENTS = [
  {
    _id: "siteSettings",
    _type: "siteSettings",
    _updatedAt: "2026-11-27T12:00:00Z",
    homeEyebrow: HOME_PAGE.eyebrow,
    homeHeadline: HOME_PAGE.headline,
    homeIntro: HOME_PAGE.intro,
    homePhoto: { _type: "image", asset: { _type: "reference", _ref: HOME_PAGE.photo } },
    homeAboutPage: { _type: "reference", _ref: "page-e2e-about-and-volunteer" },
    homeMembershipText: HOME_PAGE.membershipText,
    membershipBenefits: BENEFITS.map(({ text, levels }, i) => ({
      _type: "benefit",
      _key: `benefit-${i}`,
      benefit: text,
      levels,
    })),
    membershipFormUrl: MEMBERSHIP_FORM_URL,
    donateIntro: DONATE_PAGE.intro,
    donateImpact: [
      {
        _type: "block",
        _key: "impact-text",
        style: "normal",
        markDefs: [],
        children: [{ _type: "span", _key: "s1", text: DONATE_PAGE.impactText, marks: [] }],
      },
      ...DONATE_PAGE.impactItems.map(({ amount, text }, i) => ({
        _type: "block",
        _key: `impact-item-${i}`,
        style: "normal",
        listItem: "bullet",
        level: 1,
        markDefs: [],
        children: [
          { _type: "span", _key: "s1", text: amount, marks: ["strong"] },
          { _type: "span", _key: "s2", text, marks: [] },
        ],
      })),
      {
        _type: "block",
        _key: "impact-report",
        style: "normal",
        markDefs: [{ _type: "link", _key: "report", href: DONATE_PAGE.reportLink.href }],
        children: [
          { _type: "span", _key: "s1", text: DONATE_PAGE.reportText, marks: [] },
          { _type: "span", _key: "s2", text: DONATE_PAGE.reportLink.text, marks: ["report"] },
        ],
      },
    ],
    donationFormUrl: DONATION_FORM_URL,
    paypalDonationUrl: PAYPAL_DONATION_URL,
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
].flatMap((published) => [
  published,
  // An editor's unpublished changes, which only previews show (a shared preview link): the footer's
  // contact details, and no sponsor form yet, as before the Society's sponsor campaign is on Zeffy
  // (decision 0026). So in a preview, every page's footer holds the long email address
  // (e2e/accessibility.spec.ts) and Join's Sponsor card shows its placeholder (e2e/join.spec.ts),
  // while visitors' pages keep the built-in footer and Contact's placeholder.
  { ...published, _id: "drafts.siteSettings", ...CONTACT_DETAILS, sponsorFormUrl: undefined },
]);
