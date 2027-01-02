import { defineArrayMember, defineField, defineType } from "sanity";
import {
  MEMBERSHIP_LEVELS,
  MENU_PLACEMENTS,
  SOCIAL_PLATFORMS,
  optionList,
  optionTitle,
} from "../options";
import { BOARD_BENEFITS } from "../board-benefits";
import { DONATE_PAGE_TEXT } from "../donate-page-text";
import { HOME_PAGE_TEXT } from "../home-page-text";
import { richTextLink } from "../objects/rich-text";
import {
  donationFormTypeRule,
  hrefRule,
  levelListRules,
  payPalLinkRule,
  zeffyDonationFormRule,
  zeffyFormRule,
} from "../validation";

/** One document (a singleton, see sanity.config.ts) for settings used across the whole site. */
export const siteSettings = defineType({
  name: "siteSettings",
  title: "Site settings",
  type: "document",
  groups: [
    { name: "home", title: "Home page", default: true },
    { name: "footer", title: "Footer" },
    { name: "social", title: "Social links" },
    { name: "membership", title: "Membership" },
    { name: "donate", title: "Donate page" },
    { name: "perks", title: "Member perks" },
    { name: "menus", title: "Menus" },
    { name: "volunteers", title: "Volunteer sign-ups" },
  ],
  fields: [
    // The home page (backlog P-1) reads these through sanity/content/home-page.ts. Everything else
    // on it fills itself: the next events, the latest posts (while the blog is shown) and the
    // sponsors.
    defineField({
      name: "homeEyebrow",
      title: "Line above the headline",
      type: "string",
      group: "home",
      placeholder: HOME_PAGE_TEXT.eyebrow,
      description:
        "A few words in small capitals above the home page's headline, for example the year the Society started. While it's empty, the home page shows the words in grey.",
    }),
    defineField({
      name: "homeHeadline",
      title: "Headline",
      type: "string",
      group: "home",
      placeholder: HOME_PAGE_TEXT.headline,
      description:
        "The big headline at the top of the home page. While it's empty, the home page shows the words in grey.",
    }),
    defineField({
      name: "homeIntro",
      title: "Introduction",
      type: "text",
      rows: 3,
      group: "home",
      placeholder: HOME_PAGE_TEXT.intro,
      description:
        "A sentence or two under the headline. While it's empty, the home page shows the words in grey.",
    }),
    defineField({
      name: "homePhoto",
      title: "Background photo",
      type: "image",
      group: "home",
      options: { hotspot: true },
      description:
        "Optional. A wide photo of players on stage, in its own colors: beside the headline on a computer, above it on a phone. The page's blue fades over it where the words are, so they stay readable. It's only decoration, so it needs no description. Drag the circle onto the players' faces so they stay in view at every size.",
    }),
    defineField({
      name: "homeAboutPage",
      title: "About page",
      type: "reference",
      to: [{ type: "page" }],
      group: "home",
      options: { filter: 'visibility.audience == "everyone"' },
      description:
        "The page that tells people about the Society. The home page shows its first text and its first photo under the next events, with a button to the rest. Only pages that everyone can see are listed. While none is chosen, the home page shows the sentence about the Society from the Footer tab.",
    }),
    defineField({
      name: "homeMembershipText",
      title: "Membership band",
      type: "text",
      rows: 2,
      group: "home",
      placeholder: HOME_PAGE_TEXT.membership,
      description:
        "What members get, in a sentence, for the plum band near the bottom of the home page. It goes under the band's headline, which gives the lowest yearly price: prices come from the membership levels, not from here. While it's empty, the home page shows the words in grey.",
    }),
    defineField({
      name: "footerText",
      title: "About the Society",
      type: "text",
      rows: 2,
      group: "footer",
      description:
        "A sentence about the Society for the footer, for example A community nonprofit.",
    }),
    defineField({
      name: "mailingAddress",
      title: "Mailing address",
      type: "text",
      rows: 3,
      group: "footer",
      description: "Shown in the footer of every page.",
    }),
    defineField({
      name: "email",
      title: "Contact email",
      type: "email",
      group: "footer",
      description:
        "The Society's public email address, shown in the footer, on the Contact page and in the privacy policy, which sends people's requests about their information here.",
    }),
    defineField({
      name: "phone",
      title: "Contact phone",
      type: "string",
      group: "footer",
      description: "Optional. A public phone number for the footer.",
    }),
    defineField({
      name: "socialLinks",
      title: "Social links",
      type: "array",
      group: "social",
      description: "The Society's social media pages, shown in the footer in this order.",
      of: [
        defineArrayMember({
          name: "socialLink",
          title: "Social link",
          type: "object",
          fields: [
            defineField({
              name: "platform",
              title: "Platform",
              type: "string",
              description: "Which site the link goes to.",
              options: { list: optionList(SOCIAL_PLATFORMS) },
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: "url",
              title: "Link",
              type: "url",
              description: "The full address of the Society's page, starting with https://.",
              validation: (rule) => rule.required().uri({ scheme: ["https"] }),
            }),
          ],
          preview: {
            select: { platform: "platform", url: "url" },
            prepare: ({ platform, url }: Record<string, string | undefined>) => ({
              title: optionTitle(SOCIAL_PLATFORMS, platform) || "Social link",
              subtitle: url,
            }),
          },
        }),
      ],
    }),
    defineField({
      name: "membershipBenefits",
      title: "Membership benefits",
      type: "array",
      group: "membership",
      description:
        "The benefits table on the Membership Benefits & Join page, one row per benefit. Prices come from the payment system, not from here.",
      of: [
        defineArrayMember({
          name: "benefit",
          title: "Benefit",
          type: "object",
          fields: [
            defineField({
              name: "benefit",
              title: "Benefit",
              type: "string",
              description: "What members get, in a few words, for example Monthly newsletter.",
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: "levels",
              title: "Levels that get it",
              type: "array",
              of: [defineArrayMember({ type: "string" })],
              description: "Tick every membership level that gets this benefit.",
              options: { list: optionList(MEMBERSHIP_LEVELS), layout: "grid" },
              validation: (rule) => levelListRules(rule, { required: true }),
            }),
          ],
          preview: {
            select: { title: "benefit", levels: "levels" },
            prepare: ({ title, levels }: { title?: string; levels?: string[] }) => ({
              title: title || "New benefit",
              subtitle: (levels ?? [])
                .map((level) => optionTitle(MEMBERSHIP_LEVELS, level))
                .join(", "),
            }),
          },
        }),
      ],
    }),
    defineField({
      name: "membershipFormUrl",
      title: "Zeffy membership form",
      type: "url",
      group: "membership",
      description:
        "The address of the Society's membership form on Zeffy, from the form's Share button, like https://www.zeffy.com/en-US/ticketing/your-form-name. The Join buttons on the Membership Benefits & Join page open it. Until it's filled in, the page shows a placeholder instead of the Join buttons.",
      validation: (rule) => rule.uri({ scheme: ["https"] }).custom(zeffyFormRule),
    }),
    // Decision 0026: sponsors pay on their own Zeffy campaign, one rate per sponsor tier.
    defineField({
      name: "sponsorFormUrl",
      title: "Zeffy sponsor form",
      type: "url",
      group: "membership",
      description:
        "The address of the Society's sponsor form on Zeffy (its own campaign, with a rate for each sponsor tier), from the form's Share button, like https://www.zeffy.com/en-US/ticketing/your-form-name. The Sponsor card's Join button on the Membership Benefits & Join page opens it. Until it's filled in, the Sponsor card shows a placeholder instead of the button.",
      validation: (rule) => rule.uri({ scheme: ["https"] }).custom(zeffyFormRule),
    }),
    // Decision 0007: the daily job (lib/jobs/daily.ts) reads it through
    // sanity/content/renewal-reminders.ts, and only true turns the site's reminders off.
    defineField({
      name: "zeffySendsRenewalReminders",
      title: "Zeffy sends renewal reminders",
      type: "boolean",
      group: "membership",
      description:
        "Who reminds members to renew: the website or Zeffy, whose membership form has renewal reminders of its own (on Zeffy, in the form's Set up automated communications). Never both. While this is off, the website emails each member 30 days and 7 days before their membership ends (members on auto-renew are told it renews by itself), and Zeffy's reminders must be turned off. Turn this on only while Zeffy's are on: the website then sends neither email. The note 14 days after a membership ends goes out either way.",
    }),
    // Backlog P-6: the Donate page reads these through sanity/content/donate-page.ts.
    defineField({
      name: "donateIntro",
      title: "Introduction",
      type: "text",
      rows: 2,
      group: "donate",
      placeholder: DONATE_PAGE_TEXT.intro,
      description:
        "A sentence under the Donate page's title. While it's empty, the page shows the words in grey.",
    }),
    defineField({
      name: "donateImpact",
      title: "Where your gift goes",
      type: "array",
      group: "donate",
      description:
        "Beside the donation form: what gifts pay for, with a few examples, such as $25 buys a harmonica for a student (bold the amounts), and a line on the Society's nonprofit status and whether gifts are tax-deductible. Until it's filled in, the page shows example words in a box marked Placeholder.",
      of: [
        defineArrayMember({
          type: "block",
          styles: [{ title: "Normal", value: "normal" }],
          lists: [{ title: "Bulleted list", value: "bullet" }],
          marks: {
            decorators: [
              { title: "Bold", value: "strong" },
              { title: "Italic", value: "em" },
            ],
            annotations: [richTextLink],
          },
        }),
      ],
    }),
    defineField({
      name: "donationFormUrl",
      title: "Zeffy donation form",
      type: "url",
      group: "donate",
      description:
        "The address of the Society's donation form on Zeffy, from the form's Share button, like https://www.zeffy.com/en-US/donation-form/your-form-name. The Donate page shows the form. Until it's filled in, the page shows a placeholder instead.",
      validation: (rule) => [
        rule.uri({ scheme: ["https"] }).custom(zeffyDonationFormRule),
        rule.custom(donationFormTypeRule).warning(),
      ],
    }),
    // Decision 0041, item 8: only a link. The Zeffy form stays the main way to give.
    defineField({
      name: "paypalDonationUrl",
      title: "PayPal donation link",
      type: "url",
      group: "donate",
      description:
        "Optional. The Society's donation link from PayPal, like https://www.paypal.com/donate/?hosted_button_id=your-button-id. The Donate page shows it under the Zeffy form, as Prefer PayPal? Give with PayPal. The Zeffy form stays the main way to give, because Zeffy charges no fees. While this is empty, the page doesn't mention PayPal.",
      validation: (rule) => rule.uri({ scheme: ["https"] }).custom(payPalLinkRule),
    }),
    // Members-only (board-decisions §1, §5 and §6): sanity/content/member-perks.ts reads these for
    // My Account, for members with an active membership at the levels ticked, and nothing else
    // reads them. Other queries of Site settings list the fields they read.
    defineField({
      name: "perkCodes",
      title: "Member perk codes",
      type: "array",
      group: "perks",
      description:
        "Codes members use for their perks, such as the merchandise discount. Members only: each code shows on My Account to members at the levels ticked, while their membership is active, and nowhere else on the site.",
      of: [
        defineArrayMember({
          name: "perkCode",
          title: "Perk code",
          type: "object",
          fields: [
            defineField({
              name: "label",
              title: "Name",
              type: "string",
              description: "What the code is, for example Member discount code.",
              validation: (rule) => rule.required().max(60),
            }),
            defineField({
              name: "code",
              title: "Code",
              type: "string",
              description: "The code itself, as members show or type it, for example BLUES-MBR-26.",
              validation: (rule) => rule.required().max(40),
            }),
            defineField({
              name: "details",
              title: "How to use it",
              type: "text",
              rows: 2,
              description:
                "Optional. Where the code works and what it gets, for example 15% off Society merchandise at the merch table (not bulk orders).",
              validation: (rule) => rule.max(300),
            }),
            defineField({
              name: "levels",
              title: "Levels that get it",
              type: "array",
              of: [defineArrayMember({ type: "string" })],
              description: "Tick every membership level that gets this code.",
              options: { list: optionList(MEMBERSHIP_LEVELS), layout: "grid" },
              validation: (rule) => levelListRules(rule, { required: true }),
            }),
          ],
          preview: {
            select: { title: "label", code: "code", levels: "levels" },
            prepare: ({
              title,
              code,
              levels,
            }: {
              title?: string;
              code?: string;
              levels?: string[];
            }) => ({
              title: title || "New perk code",
              subtitle: [
                code,
                (levels ?? []).map((level) => optionTitle(MEMBERSHIP_LEVELS, level)).join(", "),
              ]
                .filter(Boolean)
                .join(" · "),
            }),
          },
        }),
      ],
    }),
    defineField({
      name: "menuLinks",
      title: "Other menu links",
      type: "array",
      group: "menus",
      description:
        "Menu links to things that aren't pages in the Studio, such as another website. Pages add themselves to menus with their own Show in menu setting.",
      of: [
        defineArrayMember({
          name: "menuLink",
          title: "Menu link",
          type: "object",
          fields: [
            defineField({
              name: "label",
              title: "Label",
              type: "string",
              description: "The words in the menu.",
              validation: (rule) => rule.required().max(30),
            }),
            defineField({
              name: "href",
              title: "Goes to",
              type: "string",
              description: "A web address (https://…) or a part of this site, such as /events.",
              validation: (rule) => rule.required().custom(hrefRule),
            }),
            defineField({
              name: "placement",
              title: "Menu",
              type: "string",
              description: "Which menu the link goes in.",
              options: {
                list: optionList(MENU_PLACEMENTS.filter(({ value }) => value !== "none")),
              },
              validation: (rule) => rule.required(),
            }),
          ],
          preview: {
            select: { title: "label", placement: "placement" },
            prepare: ({ title, placement }: Record<string, string | undefined>) => ({
              title: title || "New link",
              subtitle: optionTitle(MENU_PLACEMENTS, placement),
            }),
          },
        }),
      ],
    }),
    // Backlog P-5: only sanity/content/volunteer-coordinator.ts reads it, for the volunteer form's
    // emails, and the page learns only whether it's set. Other queries of Site settings list the
    // fields they read.
    defineField({
      name: "volunteerCoordinatorEmail",
      title: "Volunteer coordinator's email",
      type: "email",
      group: "volunteers",
      description:
        "Where the volunteer sign-up form on the website sends each sign-up: the volunteer coordinator's email address, or a shared Society one. Visitors never see it, and replying to a sign-up writes to the volunteer. Until it's filled in and published, the form shows a placeholder instead.",
    }),
  ],
  initialValue: { membershipBenefits: BOARD_BENEFITS, zeffySendsRenewalReminders: false },
  preview: { prepare: () => ({ title: "Site settings" }) },
});
