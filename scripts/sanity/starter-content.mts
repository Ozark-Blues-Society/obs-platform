/**
 * The starter content for the Society's own Sanity project (decision 0036): its real Site settings,
 * and sample events and posts to try the test site with. `pnpm content:starter`
 * (./write-starter-content.mts) writes it to a file, and Parker imports that from his laptop with
 * his own Sanity login. docs/launch/starter-content.md has the commands, including the one that
 * deletes the samples before launch.
 *
 * - Two of the settings are the Society's email and its Zeffy membership form's address. They live
 *   in Site settings, not in this public repository (decision 0032), so whoever runs the command
 *   gives them.
 * - Every sample's ID starts with "sample-" and its title (a venue's name) with "Sample:". The
 *   delete command finds them by either one.
 * - Each sample says what it shows, so the members-only ones also check the site: a visitor who can
 *   read their text has found a leak.
 *
 * Imports name their files in full (".ts"): Node runs this file directly.
 */
import { societyInstant } from "../../lib/society-time.ts";
import { BOARD_BENEFITS } from "../../sanity/schemas/board-benefits.ts";

export type StarterDocument = { _id: string; _type: string } & Record<string, unknown>;

/** The settings this repository doesn't hold. */
export type StarterValues = {
  /** The Society's public email address. */
  email: string;
  /** The address of its membership form on Zeffy, from the form's Share button. */
  membershipFormUrl: string;
};

/** The first sentence of the Society's mission (board-decisions, "The current site"). */
const FOOTER_TEXT =
  "The Ozark Blues Society is dedicated to preserving and promoting the rich heritage of blues music.";

/** The Society's pages, from board-decisions, "The current site". */
const SOCIAL_LINKS = [
  { platform: "facebook", url: "https://www.facebook.com/OzarkBluesNWA/" },
  { platform: "instagram", url: "https://www.instagram.com/ozarkbluessocietynwa" },
  { platform: "youtube", url: "https://www.youtube.com/channel/UC_3xvyXGWdEAH6037bm-bnA" },
];

/**
 * Site settings, with what the Studio fills in when an editor creates it (the benefits table, and
 * renewal reminders sent by the site): an import skips those. The fields left out are the ones
 * still to come from the board (launch runbook, step 6.5).
 */
function siteSettings({ email, membershipFormUrl }: StarterValues): StarterDocument {
  return {
    _id: "siteSettings",
    _type: "siteSettings",
    footerText: FOOTER_TEXT,
    email,
    socialLinks: SOCIAL_LINKS.map((link) => ({
      _key: link.platform,
      _type: "socialLink",
      ...link,
    })),
    membershipBenefits: BOARD_BENEFITS,
    membershipFormUrl,
    zeffySendsRenewalReminders: false,
  };
}

/** The date and time on the Society's clocks, written "2027-01-07 19:00", as Sanity stores it. */
function centralTime(text: string): string {
  const [year, month, day, hour, minute] = text.split(/[- :]/).map(Number);
  return societyInstant({ year, month, day, hour, minute }).toISOString();
}

/** A paragraph, a bulleted list or a heading. */
type TextPart = string | string[] | { heading: string };

/** Rich text as the Studio stores it. */
function richText(parts: readonly TextPart[]) {
  return parts
    .flatMap((part) => {
      if (typeof part === "string") return [{ text: part, style: "normal" }];
      if ("heading" in part) return [{ text: part.heading, style: "h2" }];
      return part.map((text) => ({ text, style: "normal", listItem: "bullet", level: 1 }));
    })
    .map(({ text, ...block }, index) => ({
      _type: "block",
      _key: `block-${index}`,
      ...block,
      markDefs: [],
      children: [{ _type: "span", _key: "text", text, marks: [] }],
    }));
}

const slug = (current: string) => ({ _type: "slug", current: `sample-${current}` });
const visibility = (membersOnly = false) => ({
  _type: "visibility",
  audience: membersOnly ? "members" : "everyone",
});

/** The venues the events are at: made-up places. */
const VENUES = [
  { key: "music-hall", name: "Sample: Music hall", address: "100 Example Street, Riverbend" },
  { key: "corner-tavern", name: "Sample: Corner tavern", address: "200 Example Street, Riverbend" },
];

type SampleEvent = {
  key: string;
  title: string;
  /** Central Time. For a repeating event, the first date. */
  start: string;
  repeats?: { frequency: "weekly" | "monthly"; until: string };
  venue: string;
  category: string;
  price: string;
  memberPrice?: string;
  membersOnly?: boolean;
  about: string;
};

const EVENTS: SampleEvent[] = [
  {
    key: "weekly-jam",
    title: "Sample: Weekly blues jam",
    start: "2027-01-07 19:00",
    repeats: { frequency: "weekly", until: "2027-03-25" },
    venue: "corner-tavern",
    category: "jam",
    price: "Free",
    about: "It was entered once and repeats every Thursday until March 25.",
  },
  {
    key: "first-friday",
    title: "Sample: First Friday house band",
    start: "2027-02-05 20:00",
    repeats: { frequency: "monthly", until: "2027-06-04" },
    venue: "corner-tavern",
    category: "concert",
    price: "$5 at the door",
    about: "It was entered once and repeats on the first Friday of each month until June 4.",
  },
  {
    key: "concert",
    title: "Sample: Saturday night concert",
    start: "2027-01-16 20:00",
    venue: "music-hall",
    category: "concert",
    price: "$15",
    memberPrice: "$10",
    about: "It has a members' price, which signed-in members see highlighted.",
  },
  {
    key: "workshop",
    title: "Sample: Harmonica workshop",
    start: "2027-01-23 14:00",
    venue: "music-hall",
    category: "workshop",
    price: "$20",
    memberPrice: "$12",
    about: "It's in the Workshop category, to try the calendar's filter with.",
  },
  {
    key: "members-social",
    title: "Sample: Members' social",
    start: "2027-01-29 18:30",
    venue: "music-hall",
    category: "society",
    price: "Free",
    membersOnly: true,
    about:
      "It's for members only. Visitors see its title and date, but not the place or this text.",
  },
];

type SamplePost = {
  key: string;
  title: string;
  /** Central Time. The site hides a post until then. */
  publishedAt: string;
  category: string;
  membersOnly?: boolean;
  excerpt: string;
  body: TextPart[];
};

const POSTS: SamplePost[] = [
  {
    key: "society-news",
    title: "Sample: News from the Society",
    publishedAt: "2027-01-01 09:00",
    category: "society-news",
    excerpt: "A sample post with a heading and a list, to show how a post looks.",
    body: [
      "Posts start with a paragraph like this one. The summary on the blog page is written separately.",
      { heading: "A heading inside the post" },
      "Below a heading there can be more text, or a list:",
      ["Upcoming shows", "Volunteer days", "Thanks to sponsors"],
    ],
  },
  {
    key: "jam-recap",
    title: "Sample: A night at the blues jam",
    publishedAt: "2027-01-01 10:00",
    category: "recap",
    excerpt: "A sample recap, in its own category, to try the blog's filter with.",
    body: [
      "A recap says how a night went: who played, who came, and what people will remember.",
      "A real one would usually open with a photo.",
    ],
  },
  {
    key: "members-notes",
    title: "Sample: Notes for members",
    publishedAt: "2027-01-01 11:00",
    category: "society-news",
    membersOnly: true,
    excerpt: "Only members can read this summary. Visitors see the headline and a prompt to join.",
    body: ["Only members can read this post."],
  },
  {
    key: "band-spotlight",
    title: "Sample: Band spotlight",
    publishedAt: "2027-01-08 09:00",
    category: "band-spotlight",
    excerpt: "A scheduled post: the site hid it until 9 AM on January 8, 2027.",
    body: ["Nobody pressed a button for this post to appear. It was waiting for its date."],
  },
];

/** The end of every sample's text: what editors and testers need to know. */
const SAMPLE_NOTE =
  "This is sample content for the test site. It gets deleted before launch, so please don't turn it into a real one: create a new one instead.";

function sampleDocuments(): StarterDocument[] {
  const venueId = (key: string) => `sample-venue-${key}`;
  return [
    ...VENUES.map(({ key, name, address }) => ({
      _id: venueId(key),
      _type: "venue",
      name,
      slug: slug(key),
      address,
    })),
    ...EVENTS.map((event) => ({
      _id: `sample-event-${event.key}`,
      _type: "event",
      title: event.title,
      slug: slug(event.key),
      start: centralTime(event.start),
      recurrence: event.repeats ?? { frequency: "none" },
      venue: { _type: "reference", _ref: venueId(event.venue) },
      category: event.category,
      priceText: event.price,
      ...(event.memberPrice && { memberPrice: event.memberPrice }),
      visibility: visibility(event.membersOnly),
      body: richText([event.about, SAMPLE_NOTE]),
    })),
    ...POSTS.map((post) => ({
      _id: `sample-post-${post.key}`,
      _type: "post",
      title: post.title,
      slug: slug(post.key),
      category: post.category,
      excerpt: post.excerpt,
      body: richText([...post.body, SAMPLE_NOTE]),
      visibility: visibility(post.membersOnly),
      includeInDigest: false,
      publishedAt: centralTime(post.publishedAt),
    })),
  ];
}

/** Every document of the starter content: Site settings, then the samples. */
export function starterDocuments(values: StarterValues): StarterDocument[] {
  return [siteSettings(values), ...sampleDocuments()];
}

/** The documents as `sanity datasets import` reads them: one to a line (NDJSON). */
export function importFile(documents: readonly StarterDocument[]): string {
  return documents.map((document) => `${JSON.stringify(document)}\n`).join("");
}
