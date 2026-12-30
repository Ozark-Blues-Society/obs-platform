// @vitest-environment node
// Runs Sanity's own schema compiler and document validation (what the Studio runs) against the
// content model, with a stand-in client, so no Sanity project is needed.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createSchema, validateDocument, type SanityDocument, type Workspace } from "sanity";
import { beforeAll, describe, expect, it } from "vitest";
import {
  EVENT_CATEGORIES as FIXTURE_EVENT_CATEGORIES,
  EVENT_TIME_ZONE,
} from "@/scripts/fixtures/events.mts";
import { LEVELS as FIXTURE_LEVELS } from "@/scripts/fixtures/members.mts";
import { gigDrafts } from "@/lib/gigs/gig-documents";
import type { GigDetails } from "@/lib/gigs/gig-state";
import { ticketingCampaign } from "@/lib/zeffy/fixtures";
import { createTestWorkspace, stubClient, type Fetch } from "@/sanity/test-workspace";
import { documentTypes, schemaTypes } from ".";
import { BOARD_BENEFITS } from "./board-benefits";
import { siteSettings } from "./documents/site-settings";
import { DONATE_PAGE_TEXT } from "./donate-page-text";
import { HOME_PAGE_TEXT } from "./home-page-text";
import {
  EVENT_CATEGORIES,
  MEMBERSHIP_LEVELS,
  RESERVED_PAGE_SLUGS,
  SOCIETY_TIME_ZONE,
} from "./options";
import { OTHER_FEATURED_SPONSORS_QUERY } from "./validation";

/** The content model on its own, compiled as the Studio compiles it. */
const schema = createSchema({ name: "obs-test", types: schemaTypes });

/** Slug checks find no other document with the same web address unless a test says otherwise. */
const defaultFetch: Fetch = (query) => {
  if (query.includes("slug.current == $slug")) return true;
  if (query === OTHER_FEATURED_SPONSORS_QUERY) return [];
  throw new Error(`Unexpected query in test: ${query}`);
};

/** The Studio's workspace, from sanity.config.ts. */
let workspace: Workspace;
beforeAll(async () => {
  workspace = await createTestWorkspace(defaultFetch);
});

/** The validation errors the Studio would show for a draft, as "path: message". */
async function errors(document: Record<string, unknown>, fetch: Fetch = defaultFetch) {
  return messages(document, "error", fetch);
}

/** The warnings the Studio would show for a draft: they don't stop it being published. */
async function warnings(document: Record<string, unknown>) {
  return messages(document, "warning", defaultFetch);
}

async function messages(
  document: Record<string, unknown>,
  level: "error" | "warning",
  fetch: Fetch,
) {
  const markers = await validateDocument({
    document: {
      _id: "drafts.test-doc",
      _createdAt: "2026-11-26T00:00:00Z",
      _updatedAt: "2026-11-26T00:00:00Z",
      _rev: "test",
      ...document,
    } as SanityDocument,
    workspace,
    getClient: () => stubClient(fetch) as never,
    getDocumentExists: async () => true,
    validateReferenceTypes: false,
  });
  return markers
    .filter((marker) => marker.level === level)
    .map(
      (marker) =>
        `${marker.path.map((s) => (typeof s === "object" && "_key" in s ? s._key : String(s))).join(".")}: ${marker.message}`,
    );
}

const ref = (id: string) => ({ _type: "reference", _ref: id });
const slug = (current: string) => ({ _type: "slug", current });
const image = (alt?: string) => ({
  _type: "image",
  asset: ref("image-abc123-1600x900-jpg"),
  ...(alt === undefined ? {} : { alt }),
});
const paragraph = (text: string) => [
  {
    _type: "block",
    _key: "p1",
    style: "normal",
    markDefs: [],
    children: [{ _type: "span", _key: "s1", text, marks: [] }],
  },
];
const everyone = { _type: "visibility", audience: "everyone" };

/** One complete, valid document of each type, shaped like the fixtures and the concept. */
const VALID: Record<string, Record<string, unknown>> = {
  page: {
    _type: "page",
    title: "Venue & Booking Directory",
    slug: slug("venue-and-booking-directory"),
    template: "directory",
    visibility: { _type: "visibility", audience: "members" },
    menuPlacement: "member-resources",
    blocks: [
      { _type: "textBlock", _key: "b1", body: paragraph("Venues that book blues in the region.") },
      { _type: "tableBlock", _key: "b2", heading: "Venue directory", source: "directory" },
      {
        _type: "formBlock",
        _key: "b3",
        form: "volunteer",
        helpOptions: ["Door / merch table at shows", "Blues in the Schools"],
      },
      { _type: "boardListBlock", _key: "b4", heading: "Board of directors" },
    ],
  },
  event: {
    _type: "event",
    title: "Delta Night: The Mavis Crane Band",
    slug: slug("delta-night-the-mavis-crane-band"),
    start: "2026-12-06T02:00:00Z",
    recurrence: { frequency: "none" },
    venue: ref("fixture-venue-old-mill"),
    category: "concert",
    priceText: "$15",
    memberPrice: "$10",
    visibility: everyone,
    image: image("Band performing on stage under warm lights"),
    body: paragraph("Hill-country grooves and slide guitar. Doors at 7."),
  },
  post: {
    _type: "post",
    title: "Fall Fest Recap: 1,200 Fans and a Whole Lot of Slide Guitar",
    slug: slug("fall-fest-recap"),
    coverImage: image("Crowd in front of the stage at Fall Fest"),
    category: "recap",
    author: ref("person-communications"),
    excerpt: "Two days, eleven bands, and one very muddy field.",
    body: paragraph("Here are the highlights and photo gallery."),
    visibility: everyone,
    includeInDigest: true,
    publishedAt: "2026-10-14T15:00:00Z",
  },
  sponsor: {
    _type: "sponsor",
    name: "Riverbend Brewing Co.",
    website: "https://example.com",
    logo: image("Riverbend Brewing Co. logo"),
    tier: ref("sponsor-tier-sponsor"),
    featured: true,
    blurb: "Riverbend has hosted our Tuesday Open Jam for six years.",
    endsAt: "2027-12-31",
  },
  sponsorTier: {
    _type: "sponsorTier",
    name: "Sponsor",
    pricePerYear: 500,
    benefits: ["Everything Individual members get", "Sponsor Spotlight highlight"],
    logoPlacement: "large",
    sortOrder: 1,
  },
  venue: {
    _type: "venue",
    name: "Old Mill Music Hall",
    slug: slug("old-mill-music-hall"),
    address: "410 Mill Street, Riverbend",
    mapUrl: "https://example.com/map/old-mill-music-hall",
  },
  directoryEntry: {
    _type: "directoryEntry",
    venue: ref("fixture-venue-old-mill"),
    bookingContact: { phone: "(479) 555-0164", name: "Sam Ortega" },
    features: ["house-pa", "all-ages", "other"],
    notes: "Sound tech provided.",
  },
  person: {
    _type: "person",
    name: "Dee Harmon",
    role: "Volunteer of the Year",
    boardMember: true,
    boardOrder: 3,
  },
  siteSettings: {
    _id: "drafts.siteSettings",
    _type: "siteSettings",
    homeEyebrow: "A community nonprofit",
    homeHeadline: "Live music, local players, and the people who keep the blues alive.",
    homeIntro: "Concerts, jams, workshops, and a home for Ozarks musicians.",
    // Decoration behind the headline: no alt text.
    homePhoto: image(),
    homeAboutPage: ref("page-about"),
    homeMembershipText: "Members-only events, the monthly newsletter and more.",
    footerText: "A community nonprofit.",
    email: "info@example.org",
    socialLinks: [
      { _type: "socialLink", _key: "fb", platform: "facebook", url: "https://example.com/obs" },
    ],
    membershipBenefits: BOARD_BENEFITS,
    donateIntro: "Your gift keeps the Thursday jams free.",
    donateImpact: [
      {
        _type: "block",
        _key: "d1",
        style: "normal",
        listItem: "bullet",
        level: 1,
        markDefs: [{ _type: "link", _key: "l1", href: "/events" }],
        children: [
          { _type: "span", _key: "s1", text: "$100", marks: ["strong"] },
          { _type: "span", _key: "s2", text: " covers a month of ", marks: [] },
          { _type: "span", _key: "s3", text: "free jams", marks: ["l1"] },
        ],
      },
    ],
    donationFormUrl: "https://www.zeffy.com/en-US/donation-form/give-to-the-blues",
    paypalDonationUrl: "https://www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
    perkCodes: [
      {
        _type: "perkCode",
        _key: "p1",
        label: "Member discount code",
        code: "BLUES-MBR-26",
        details: "15% off Society merchandise at the merch table (not bulk orders).",
        levels: ["individual", "artist", "sponsor"],
      },
    ],
    menuLinks: [
      {
        _type: "menuLink",
        _key: "m1",
        label: "Festival",
        href: "https://example.org",
        placement: "events",
      },
    ],
  },
};

/** Every top-level route segment under app/, looking inside route groups like (site). */
function appRouteSegments(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^[_[@]/.test(entry.name))
    .flatMap((entry) =>
      /^\(.+\)$/.test(entry.name) ? appRouteSegments(join(dir, entry.name)) : [entry.name],
    );
}

/** Fields without a description, as dotted paths, walking objects, arrays and link annotations. */
type Definition = {
  name?: string;
  type?: string;
  description?: unknown;
  fields?: Definition[];
  of?: Definition[];
  marks?: { annotations?: Definition[] };
};
function undescribedFields(definition: Definition, path: string): string[] {
  return [
    ...(definition.fields ?? []).flatMap((field) => {
      const here = `${path}.${field.name}`;
      const described =
        typeof field.description === "string" && field.description.trim().length >= 10;
      return [...(described ? [] : [here]), ...undescribedFields(field, here)];
    }),
    ...(definition.of ?? []).flatMap((member) =>
      undescribedFields(member, `${path}[${member.name ?? member.type}]`),
    ),
    ...(definition.marks?.annotations ?? []).flatMap((annotation) =>
      undescribedFields(annotation, `${path}{${annotation.name}}`),
    ),
  ];
}

describe("the content model", () => {
  it("compiles with no schema errors or warnings", () => {
    const groups = (
      schema as unknown as {
        _validation?: {
          path: { name?: string; type?: string }[];
          problems: { severity: string; message: string }[];
        }[];
      }
    )._validation;
    const problems = (groups ?? []).flatMap((group) =>
      group.problems.map(
        (problem) =>
          `${problem.severity}: ${group.path.map((p) => p.name ?? p.type).join(" > ")}: ${problem.message}`,
      ),
    );
    expect(problems).toEqual([]);
  });

  it("has the document types the architecture and the backlog list", () => {
    expect(documentTypes.map((type) => type.name).sort()).toEqual(
      [
        "directoryEntry",
        "event",
        "page",
        "person",
        "post",
        "siteSettings",
        "sponsor",
        "sponsorTier",
        "venue",
      ].sort(),
    );
  });

  it("describes every field in plain language for volunteers", () => {
    const missing = schemaTypes.flatMap((type) => undescribedFields(type as Definition, type.name));
    expect(missing).toEqual([]);
  });

  it("keeps the members' venue directory off the public venue type, with the board's fields", () => {
    type Field = {
      name: string;
      type: {
        title?: string;
        description?: string;
        fields?: Field[];
        options?: { list?: { title: string }[] };
      };
    };
    const { fields: venue } = schema.get("venue") as { fields: Field[] };
    expect(venue.map((field) => field.name)).toEqual(["name", "slug", "address", "mapUrl"]);

    // Venue (its name and address), phone, contact name and notes, and no more (decision 0041).
    const { fields: entry } = schema.get("directoryEntry") as { fields: Field[] };
    expect(entry.map((field) => field.name)).toEqual([
      "venue",
      "bookingContact",
      "features",
      "notes",
    ]);
    const [, contact, features] = entry;
    const contactFields = contact.type.fields ?? [];
    expect(contactFields.map(({ name, type }) => [name, type.title])).toEqual([
      ["phone", "Phone"],
      ["name", "Contact name"],
    ]);
    expect(features.type.title).toBe("Notes");
    expect(features.type.options?.list?.map((choice) => choice.title)).toEqual([
      "House PA",
      "Seasonal",
      "Outdoor",
      "Smoking venue",
      "All ages",
      "Other",
    ]);
    for (const field of [...entry.slice(1), ...contactFields]) {
      expect(field.type.description, field.name).toContain(
        "Only members whose membership is active see this.",
      );
    }
  });

  it("uses the levels, categories and time zone the fixtures use", () => {
    expect(MEMBERSHIP_LEVELS.map((level) => level.value)).toEqual([...FIXTURE_LEVELS]);
    expect(EVENT_CATEGORIES.map((category) => category.value)).toEqual(
      FIXTURE_EVENT_CATEGORIES.map((category) => category.toLowerCase()),
    );
    expect(SOCIETY_TIME_ZONE).toBe(EVENT_TIME_ZONE);
  });

  it("reserves every top-level route in app/, so no page can hide behind one", () => {
    const appDir = fileURLToPath(new URL("../../app/", import.meta.url));
    const segments = appRouteSegments(appDir);
    expect(segments.length).toBeGreaterThan(0);
    expect(
      segments.filter((segment) => !(RESERVED_PAGE_SLUGS as readonly string[]).includes(segment)),
    ).toEqual([]);
  });
});

describe("Studio validation", () => {
  it.each(Object.keys(VALID))("accepts a complete %s", async (type) => {
    expect(await errors(VALID[type])).toEqual([]);
  });

  it.each([
    ["page", ["title", "slug", "template", "visibility", "menuPlacement", "blocks"]],
    ["event", ["title", "slug", "start", "recurrence", "category", "visibility"]],
    ["post", ["title", "slug", "category", "excerpt", "body", "visibility", "publishedAt"]],
    ["sponsor", ["name", "tier"]],
    ["sponsorTier", ["name", "logoPlacement"]],
    ["venue", ["name", "slug", "address"]],
    ["directoryEntry", ["venue"]],
    ["person", ["name"]],
  ])("requires the %s fields editors must fill in", async (type, required) => {
    const found = await errors({ _type: type });
    // A missing object also fails its own required parts (slug.current, visibility.audience).
    expect(found.every((error) => error.endsWith(": Required"))).toBe(true);
    const fields = new Set(found.map((error) => error.split(/[.:]/)[0]));
    expect([...fields].sort()).toEqual([...required].sort());
  });

  it("accepts the drafts a member's gig becomes (decision 0003), so an editor can publish them as they are", async () => {
    const gig: GigDetails = {
      title: "The Mavis Crane Band",
      date: "2026-12-04",
      start: "2026-12-05T02:00:00.000Z",
      venue: { kind: "listed", id: "fixture-venue-old-mill" },
      price: "$10 at the door",
      description: "Hill-country grooves and slide guitar.\n\nDoors at 7.",
      photoAlt: "The band on stage under warm lights",
    };
    const drafts = (venue: GigDetails["venue"], directorOf: string | null = null) =>
      gigDrafts({
        gig: { ...gig, venue },
        submitter: {
          profileId: "00000000-0000-4000-8100-000000000019",
          name: "Marcus Lane",
          directorOf,
        },
        ids: { event: "gig-event-test", venue: "gig-venue-test" },
        photo: { assetId: "image-abc123-1600x900-jpg", alt: "The band on stage under warm lights" },
      });

    expect(await errors(drafts(gig.venue).event)).toEqual([]);
    // As that venue's director (decision 0030).
    expect(await errors(drafts(gig.venue, "fixture-venue-old-mill").event)).toEqual([]);
    const atNewVenue = drafts({
      kind: "new",
      name: "The Blue Room",
      address: "12 Main Street\nEureka Springs",
      mapUrl: "https://maps.example.com/blue-room",
    });
    expect(await errors(atNewVenue.event)).toEqual([]);
    expect(await errors(atNewVenue.venue!)).toEqual([]);
  });

  it("keeps a gig's submission fields read-only, and hidden on other events", () => {
    type Field = {
      name: string;
      type: { readOnly?: unknown; hidden?: (context: { value: unknown }) => boolean };
    };
    const fields = (schema.get("event") as { fields: Field[] }).fields;
    const set = {
      submittedBy: { profileId: "x", name: "Marcus Lane" },
      submissionStatus: "pending",
    };
    for (const [name, value] of Object.entries(set)) {
      const field = fields.find((each) => each.name === name)?.type;
      expect(field?.readOnly, name).toBe(true);
      expect(field?.hidden?.({ value: undefined }), name).toBe(true);
      expect(field?.hidden?.({ value }), name).toBe(false);
    }
    // Which venue's director sent it, on those events only.
    const directorOf = (
      fields.find((each) => each.name === "submittedBy")?.type as unknown as { fields: Field[] }
    ).fields.find((each) => each.name === "directorOf")?.type;
    expect(directorOf?.hidden?.({ value: undefined })).toBe(true);
    expect(directorOf?.hidden?.({ value: { _ref: "venue-riverside" } })).toBe(false);
  });

  it("says in the list which events waiting came from a venue's director, and only those", () => {
    const { preview } = schema.get("event") as {
      preview: {
        select: Record<string, string>;
        prepare: (selection: Record<string, unknown>) => { subtitle?: string };
      };
    };
    // Whole, so the Studio reads it off the event rather than following the reference to the venue.
    expect(preview.select).toMatchObject({
      submittedBy: "submittedBy",
      submissionStatus: "submissionStatus",
    });

    const member = { profileId: "x", name: "Marcus Lane" };
    const director = {
      ...member,
      directorOf: { _type: "reference", _ref: "venue-riverside", _weak: true },
    };
    const subtitle = (changes: Record<string, unknown>) =>
      preview.prepare({ title: "Blues", start: "2026-12-05T02:00:00.000Z", ...changes }).subtitle;
    expect(subtitle({ submittedBy: director, submissionStatus: "pending" })).toBe(
      "Fri, Dec 4, 2026 · Venue director",
    );
    for (const other of [
      { submittedBy: member, submissionStatus: "pending" },
      { submittedBy: director, submissionStatus: "published" },
      { submittedBy: director, submissionStatus: "declined" },
      {},
    ]) {
      expect(subtitle(other)).toBe("Fri, Dec 4, 2026");
    }
  });

  it("rejects a web address another document of the same type uses", async () => {
    const taken: Fetch = (query, params) => {
      if (query.includes("slug.current == $slug")) {
        expect(params).toMatchObject({ docType: "post", slug: "fall-fest-recap" });
        return false;
      }
      return defaultFetch(query, params);
    };
    expect(await errors(VALID.post, taken)).toEqual(["slug: Slug is already in use"]);
  });

  it("rejects a page web address that an app route uses, and one with spaces or capitals", async () => {
    expect(await errors({ ...VALID.page, slug: slug("events") })).toEqual([
      "slug: The website already uses /events for something else. Choose a different web address.",
    ]);
    expect(await errors({ ...VALID.post, slug: slug("Fall Fest") })).toEqual([
      expect.stringMatching(/^slug: Use only lowercase .* Generate makes one from the title\.$/),
    ]);
  });

  it("gives each venue a web address for its page, made from its name (backlog V-3)", async () => {
    type SlugField = {
      name: string;
      type: { description?: string; options?: { source?: string } };
    };
    const field = (schema.get("venue") as { fields: SlugField[] }).fields.find(
      (each) => each.name === "slug",
    );
    expect(field?.type.options?.source).toBe("name");
    expect(field?.type.description).toContain("for example /venues/old-mill-music-hall");
    expect(field?.type.description).toContain("Press Generate to make it from the name.");

    const taken: Fetch = (query, params) => {
      if (query.includes("slug.current == $slug")) {
        expect(params).toMatchObject({ docType: "venue", slug: "old-mill-music-hall" });
        return false;
      }
      return defaultFetch(query, params);
    };
    expect(await errors(VALID.venue, taken)).toEqual(["slug: Slug is already in use"]);
    expect(await errors({ ...VALID.venue, slug: slug("Old Mill") })).toEqual([
      expect.stringMatching(/^slug: Use only lowercase .* Generate makes one from the name\.$/),
    ]);
    // Venue pages live under /venues, so no page can have that address.
    expect(await errors({ ...VALID.page, slug: slug("venues") })).toEqual([
      "slug: The website already uses /venues for something else. Choose a different web address.",
    ]);
  });

  it("checks a repeating event's last date against its first date", async () => {
    const weekly = (until?: string) => ({
      ...VALID.event,
      start: "2026-12-04T01:00:00Z", // December 3, 7 p.m. Central
      recurrence: { frequency: "weekly", ...(until ? { until } : {}) },
    });
    expect(await errors(weekly())).toEqual([
      "recurrence.until: Choose the last date it repeats on.",
    ]);
    expect(await errors(weekly("2026-12-03"))).toEqual([
      "recurrence.until: The last date must be after the first date (December 3, 2026).",
    ]);
    expect(await errors(weekly("2026-12-04"))).toEqual([]);
  });

  it("allows only one featured sponsor at a time", async () => {
    let asked: Record<string, unknown> = {};
    const anotherFeatured: Fetch = (query, params) => {
      if (query === OTHER_FEATURED_SPONSORS_QUERY) {
        asked = params;
        return ["Old Mill Music Hall"];
      }
      return defaultFetch(query, params);
    };
    expect(await errors(VALID.sponsor, anotherFeatured)).toEqual([
      "featured: Only one sponsor can be featured at a time, and Old Mill Music Hall is featured now. Turn off Featured there and publish that sponsor first.",
    ]);
    expect(asked).toMatchObject({ publishedId: "test-doc" });
    // An unfeatured sponsor never conflicts.
    expect(await errors({ ...VALID.sponsor, featured: false }, anotherFeatured)).toEqual([]);
  });

  it("needs spotlight text for a featured sponsor", async () => {
    expect(await errors({ ...VALID.sponsor, blurb: undefined })).toEqual([
      "blurb: Write the spotlight text: it shows while this sponsor is featured.",
    ]);
  });

  it("needs at least one level when only some levels can see an item", async () => {
    const limited = (levels?: string[]) => ({
      ...VALID.post,
      visibility: { _type: "visibility", audience: "levels", ...(levels ? { levels } : {}) },
    });
    expect(await errors(limited())).toEqual([
      "visibility.levels: Tick at least one membership level, or choose who can see this above.",
    ]);
    expect(await errors(limited(["artist", "sponsor"]))).toEqual([]);
    expect(await warnings(limited(["artist", "sponsor"]))).toEqual([]);
  });

  it("warns about a level the Society no longer has, and still publishes", async () => {
    const old =
      "This was saved for a level the Society no longer has: Band (counts as Artist) and Business (counts as Sponsor). Tick the levels again. If the ticks already look right, untick one and tick it again.";
    const levels = ["band", "business", "sponsor"];
    const post = (audience: string) => ({
      ...VALID.post,
      visibility: { _type: "visibility", audience, levels },
    });
    expect(await warnings(post("levels"))).toEqual([`visibility.levels: ${old}`]);
    expect(await errors(post("levels"))).toEqual([]);
    // For the other audiences the levels are hidden and mean nothing, so nothing to fix.
    for (const audience of ["members", "everyone"]) {
      expect(await warnings(post(audience))).toEqual([]);
      expect(await errors(post(audience))).toEqual([]);
    }

    const settings = {
      _id: "drafts.siteSettings",
      _type: "siteSettings",
      membershipBenefits: [{ _type: "benefit", _key: "b1", benefit: "Newsletter", levels }],
      perkCodes: [{ _type: "perkCode", _key: "p1", label: "Discount", code: "BLUES", levels }],
    };
    expect(await warnings(settings)).toEqual([
      `membershipBenefits.b1.levels: ${old}`,
      `perkCodes.p1.levels: ${old}`,
    ]);
    expect(await errors(settings)).toEqual([]);
  });

  it("stops anything that isn't a level, and a benefit or perk code for no level", async () => {
    const wrong =
      "Not a membership level: family. Tick the levels again. If the ticks already look right, untick one and tick it again.";
    const post = (levels: string[]) => ({
      ...VALID.post,
      visibility: { _type: "visibility", audience: "levels", levels },
    });
    expect(await errors(post(["artist", "family"]))).toEqual([`visibility.levels: ${wrong}`]);
    const settings = (levels?: string[]) => ({
      _id: "drafts.siteSettings",
      _type: "siteSettings",
      membershipBenefits: [{ _type: "benefit", _key: "b1", benefit: "Newsletter", levels }],
      perkCodes: [{ _type: "perkCode", _key: "p1", label: "Discount", code: "BLUES", levels }],
    });
    expect(await errors(settings(["family"]))).toEqual([
      `membershipBenefits.b1.levels: ${wrong}`,
      `perkCodes.p1.levels: ${wrong}`,
    ]);
    expect(await errors(settings())).toEqual([
      "membershipBenefits.b1.levels: Required",
      "perkCodes.p1.levels: Required",
    ]);
  });

  it("asks what Other stands for in a venue's notes, and takes only the board's ticks", async () => {
    const entry = VALID.directoryEntry;
    const say = "notes: Say what Other stands for, or untick it.";
    expect(await errors({ ...entry, notes: undefined })).toEqual([say]);
    expect(await errors({ ...entry, notes: "  " })).toEqual([say]);
    expect(await errors({ ...entry, features: ["outdoor"], notes: undefined })).toEqual([]);
    expect(await errors({ ...entry, features: undefined, notes: undefined })).toEqual([]);
    expect(await errors({ ...entry, features: ["karaoke"], notes: undefined })).toHaveLength(1);
  });

  it("still publishes a Directory entry from before decision 0041, and warns about its notes", async () => {
    const before = {
      _type: "directoryEntry",
      venue: ref("fixture-venue-old-mill"),
      capacity: "350",
      pay: "Door split or guarantee",
      notes: "Sound tech provided.",
      bookingContact: { name: "Sam Ortega", email: "booking.oldmill@example.com" },
    };
    expect(await errors(before)).toEqual([]);
    expect(await warnings(before)).toEqual([
      "notes: The website doesn't show this text unless Other is ticked. Tick Other, or clear the box.",
    ]);
    expect(await warnings({ ...before, features: ["other"] })).toEqual([]);
    expect(await warnings({ ...before, notes: undefined })).toEqual([]);
  });

  it("shows the notes' Other box once Other is ticked, and while it holds text", () => {
    type Hidden = (context: { parent?: unknown; value?: unknown }) => boolean;
    const { fields } = schema.get("directoryEntry") as {
      fields: { name: string; type: { hidden?: Hidden } }[];
    };
    const hidden = fields.find((field) => field.name === "notes")!.type.hidden!;
    expect(hidden({ parent: undefined, value: undefined })).toBe(true);
    expect(hidden({ parent: { features: ["outdoor"] }, value: undefined })).toBe(true);
    expect(hidden({ parent: { features: ["outdoor", "other"] }, value: undefined })).toBe(false);
    expect(hidden({ parent: {}, value: "Sound tech provided." })).toBe(false);
  });

  it("checks members-only files: link text, and a code from the website", async () => {
    const withFiles = (type: "page" | "post" | "event", files: object[]) => ({
      ...VALID[type],
      memberFiles: files.map((file, i) => ({ _key: `f${i}`, _type: "memberFile", ...file })),
    });
    const code = "3f2b9c1e-8d4a-4e6f-9b2c-7a1d5e8f0c3b";
    for (const type of ["page", "post", "event"] as const) {
      expect(
        await errors(withFiles(type, [{ title: "Board minutes (PDF)", fileId: code }])),
      ).toEqual([]);
    }
    expect(
      await errors(
        withFiles("post", [
          { title: "Pasted badly", fileId: "https://example.org/minutes.pdf" },
          { fileId: ` ${code} ` },
          { title: "No code" },
        ]),
      ),
    ).toEqual([
      "memberFiles.f0.fileId: Paste the file's code from the website's Members-only files screen. It looks like 3f2b9c1e-8d4a-4e6f-9b2c-7a1d5e8f0c3b.",
      "memberFiles.f1.title: Required",
      "memberFiles.f2.fileId: Required",
    ]);
  });

  it("checks an event's Zeffy ticket sale: an https web address, and a campaign code from Zeffy", async () => {
    const withSale = (sale: object) => ({
      ...VALID.event,
      zeffyCampaign: { _type: "zeffyCampaign", ...sale },
    });
    const code = ticketingCampaign.id;
    const zeffyUrl = "https://www.zeffy.com/en-US/ticketing/winter-blues-weekend";

    // Picked from the list (both), pasted (the address only), or cleared (neither).
    for (const sale of [{ campaignId: code, url: zeffyUrl }, { url: zeffyUrl }, {}]) {
      expect(await errors(withSale(sale)), JSON.stringify(sale)).toEqual([]);
      expect(await warnings(withSale(sale)), JSON.stringify(sale)).toEqual([]);
    }

    const notHttps =
      "Paste the ticket sale's whole web address from Zeffy. It starts with https://.";
    expect(await errors(withSale({ url: "http://www.zeffy.com/en-US/ticketing/x" }))).toEqual([
      `zeffyCampaign.url: ${notHttps}`,
    ]);
    expect(await errors(withSale({ url: "www.zeffy.com/en-US/ticketing/x" }))).toEqual([
      // Sanity's own check of every web address field, then this field's, which says what to do.
      "zeffyCampaign.url: Not a valid URL",
      `zeffyCampaign.url: ${notHttps}`,
    ]);
    expect(await errors(withSale({ campaignId: code }))).toEqual([
      "zeffyCampaign.url: Remove the ticket sale and pick it from the list again, or paste its web address.",
    ]);
    expect(await errors(withSale({ campaignId: "not a code!", url: zeffyUrl }))).toEqual([
      "zeffyCampaign.campaignId: This isn't a Zeffy campaign code. Remove the ticket sale and pick it from the list again.",
    ]);

    // An address elsewhere may be a mistake (the event's Facebook page, say), but doesn't stop
    // publishing.
    const elsewhere = withSale({ url: ticketingCampaign.url });
    expect(await errors(elsewhere)).toEqual([]);
    expect(await warnings(elsewhere)).toEqual([
      "zeffyCampaign.url: This isn't a Zeffy address, so the event page won't offer Buy tickets. Check that you copied the ticket sale's own page on Zeffy: its address starts with https://www.zeffy.com/.",
    ]);
  });

  it("keeps a picked ticket sale's web address with its code: only a pasted one can be edited", () => {
    type Field = { name: string; type: { readOnly?: unknown } };
    const fields = (schema.get("zeffyCampaign") as { fields: Field[] }).fields;
    const readOnly = (name: string, parent: object) => {
      const rule = fields.find((field) => field.name === name)?.type.readOnly;
      return typeof rule === "function" ? rule({ parent }) : rule;
    };
    expect(fields.map((field) => field.name)).toEqual(["url", "campaignId"]);
    expect(readOnly("url", { campaignId: ticketingCampaign.id })).toBe(true);
    expect(readOnly("url", {})).toBe(false);
    expect(readOnly("campaignId", {})).toBe(true);
  });

  it("needs alt text on every uploaded image, including photos inside text", async () => {
    expect(await errors({ ...VALID.event, image: image() })).toEqual([
      "image.alt: Describe the image for people who can't see it.",
    ]);
    const body = [
      ...paragraph("Photos below."),
      { _type: "image", _key: "photo1", asset: ref("image-def-800x600-jpg") },
    ];
    expect(await errors({ ...VALID.post, body })).toEqual([
      "body.photo1.alt: Describe the image for people who can't see it.",
    ]);
  });

  it("checks page blocks: video links, table rows and button links", async () => {
    const withBlocks = (blocks: Record<string, unknown>[]) => ({ ...VALID.page, blocks });
    expect(
      await errors(
        withBlocks([
          { _type: "videoBlock", _key: "v", url: "https://example.org/clip.mp4", title: "Clip" },
        ]),
      ),
    ).toEqual([
      expect.stringMatching(/^blocks\.v\.url: Paste the link to a YouTube or Vimeo video/),
    ]);
    expect(
      await errors(
        withBlocks([
          {
            _type: "tableBlock",
            _key: "t",
            heading: "Prices",
            source: "custom",
            columns: ["Level", "Price"],
            rows: [{ _type: "tableRow", _key: "r1", cells: ["Band"] }],
          },
        ]),
      ),
    ).toEqual([
      "blocks.t.rows: Row 1 has 1 cell, but the table has 2 columns. Give every row one cell per column.",
    ]);
    expect(
      await errors(
        withBlocks([
          {
            _type: "buttonBlock",
            _key: "b",
            label: "Join now",
            link: { _type: "link", href: "javascript:alert(1)" },
          },
        ]),
      ),
    ).toEqual([expect.stringMatching(/^blocks\.b\.link\.href: Use a web address/)]);
  });

  it("checks the volunteer form's ways to help and the board list's heading", async () => {
    const withBlocks = (blocks: Record<string, unknown>[]) => ({ ...VALID.page, blocks });
    expect(
      await errors(
        withBlocks([
          {
            _type: "formBlock",
            _key: "f",
            form: "volunteer",
            helpOptions: ["Door table", "Door table", "x".repeat(81), ""],
          },
          { _type: "boardListBlock", _key: "bl" },
        ]),
      ),
    ).toEqual([
      "blocks.bl.heading: Required",
      "blocks.f.helpOptions.0: Can't be a duplicate",
      "blocks.f.helpOptions.1: Can't be a duplicate",
      "blocks.f.helpOptions.2: Must be at most 80 characters long",
      "blocks.f.helpOptions.3: Required",
    ]);
    expect(
      await errors(
        withBlocks([
          {
            _type: "formBlock",
            _key: "f",
            form: "volunteer",
            helpOptions: Array.from({ length: 13 }, (_, index) => `Way ${index + 1}`),
          },
        ]),
      ),
    ).toEqual(["blocks.f.helpOptions: Must have at most 12 items"]);
  });

  it("takes an email address, or nothing, for the volunteer coordinator", async () => {
    const settings = (volunteerCoordinatorEmail?: string) => ({
      _id: "drafts.siteSettings",
      _type: "siteSettings",
      volunteerCoordinatorEmail,
    });
    expect(await errors(settings("volunteers@example.org"))).toEqual([]);
    expect(await errors(settings())).toEqual([]);
    expect(await errors(settings("volunteers at example.org"))).toEqual([
      expect.stringMatching(/^volunteerCoordinatorEmail: /),
    ]);
  });

  it("requires each perk code's name, code and levels, and keeps the code short", async () => {
    const settings = (perkCode: object) => ({
      _id: "drafts.siteSettings",
      _type: "siteSettings",
      perkCodes: [{ _type: "perkCode", _key: "p1", ...perkCode }],
    });
    expect(await errors(settings({}))).toEqual([
      "perkCodes.p1.label: Required",
      "perkCodes.p1.code: Required",
      "perkCodes.p1.levels: Required",
    ]);
    expect(
      await errors(
        settings({
          label: "Sponsor discount code",
          code: "S".repeat(41),
          levels: ["sponsor", "sponsor"],
        }),
      ),
    ).toEqual([
      "perkCodes.p1.code: Must be at most 40 characters long",
      "perkCodes.p1.levels.0: Can't be a duplicate",
      "perkCodes.p1.levels.1: Can't be a duplicate",
    ]);
  });

  it.each(["membershipFormUrl", "sponsorFormUrl"])(
    "accepts only a Zeffy form's address for %s",
    async (field) => {
      const settings = (link: string) => ({
        _id: "drafts.siteSettings",
        _type: "siteSettings",
        [field]: link,
      });
      expect(
        await errors(settings("https://www.zeffy.com/en-US/ticketing/become-a-member")),
      ).toEqual([]);
      expect(await errors(settings("https://example.com/join"))).toEqual([
        `${field}: Paste the form's address from its Share button in Zeffy. It looks like https://www.zeffy.com/en-US/ticketing/your-form-name.`,
      ]);
      expect(
        await errors(settings("http://www.zeffy.com/en-US/ticketing/become-a-member")),
      ).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^${field}: `))]));
    },
  );

  it("accepts only a Zeffy form's address for the donation form, and warns about other kinds", async () => {
    const settings = (donationFormUrl: string) => ({
      _id: "drafts.siteSettings",
      _type: "siteSettings",
      donationFormUrl,
    });
    const donationForm = settings("https://www.zeffy.com/en-US/donation-form/give-to-the-blues");
    expect(await errors(donationForm)).toEqual([]);
    expect(await warnings(donationForm)).toEqual([]);
    expect(await errors(settings("https://example.com/donate"))).toEqual([
      expect.stringMatching(/^donationFormUrl: Paste the form's address from its Share button/),
    ]);
    expect(await errors(settings("http://www.zeffy.com/en-US/donation-form/give"))).toEqual(
      expect.arrayContaining([expect.stringMatching(/^donationFormUrl: /)]),
    );
    // The membership form saves, with a warning: the Donate page would take memberships.
    const membershipForm = settings("https://www.zeffy.com/en-US/ticketing/become-a-member");
    expect(await errors(membershipForm)).toEqual([]);
    expect(await warnings(membershipForm)).toEqual([
      expect.stringMatching(/^donationFormUrl: This doesn't look like a donation form/),
    ]);
  });

  it("accepts only an https PayPal address for the PayPal donation link, and doesn't ask for one", async () => {
    const settings = (paypalDonationUrl?: string) => ({
      _id: "drafts.siteSettings",
      _type: "siteSettings",
      ...(paypalDonationUrl && { paypalDonationUrl }),
    });
    for (const link of [
      undefined,
      "https://www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH",
      "https://paypal.me/examplename",
    ]) {
      expect(await errors(settings(link)), link).toEqual([]);
      expect(await warnings(settings(link)), link).toEqual([]);
    }
    expect(await errors(settings("https://example.com/donate"))).toEqual([
      expect.stringMatching(/^paypalDonationUrl: Paste the whole donation link PayPal gives you/),
    ]);
    expect(
      await errors(settings("http://www.paypal.com/donate/?hosted_button_id=ABCDE12345FGH")),
    ).toEqual(expect.arrayContaining([expect.stringMatching(/^paypalDonationUrl: /)]));
  });

  it("keeps the Donate page's words, form and PayPal link on a tab of their own, the sentence in grey while empty", () => {
    type Block = { type: string; styles?: unknown; lists?: unknown; marks?: unknown };
    type Field = { name: string; group?: string; placeholder?: string; of?: Block[] };
    const fields = siteSettings.fields as Field[];
    expect(siteSettings.groups).toContainEqual({ name: "donate", title: "Donate page" });
    expect(fields.filter((field) => field.group === "donate")).toEqual([
      expect.objectContaining({ name: "donateIntro", placeholder: DONATE_PAGE_TEXT.intro }),
      expect.objectContaining({ name: "donateImpact" }),
      expect.objectContaining({ name: "donationFormUrl" }),
      expect.objectContaining({ name: "paypalDonationUrl" }),
    ]);
    // Paragraphs and bulleted lists with bold, italic and links: no headings under the page's
    // "Where it goes", and no photos or videos beside the form.
    const impact = fields.find((field) => field.name === "donateImpact");
    expect(impact?.of).toEqual([
      expect.objectContaining({
        type: "block",
        styles: [{ title: "Normal", value: "normal" }],
        lists: [{ title: "Bulleted list", value: "bullet" }],
        marks: expect.objectContaining({
          decorators: [
            { title: "Bold", value: "strong" },
            { title: "Italic", value: "em" },
          ],
        }),
      }),
    ]);
  });

  it("opens Site settings on the home page's words, photo and About page, showing the approved words while empty", () => {
    type Field = { name: string; group?: string; placeholder?: string };
    const fields = siteSettings.fields as Field[];
    expect(siteSettings.groups?.[0]).toEqual({ name: "home", title: "Home page", default: true });
    expect(siteSettings.groups?.filter((group) => group.default)).toHaveLength(1);
    expect(fields.filter((field) => field.group === "home")).toEqual([
      expect.objectContaining({ name: "homeEyebrow", placeholder: HOME_PAGE_TEXT.eyebrow }),
      expect.objectContaining({ name: "homeHeadline", placeholder: HOME_PAGE_TEXT.headline }),
      expect.objectContaining({ name: "homeIntro", placeholder: HOME_PAGE_TEXT.intro }),
      expect.objectContaining({ name: "homePhoto" }),
      // A page visitors can see: the home page shows part of it to everyone (decision 0041).
      expect.objectContaining({
        name: "homeAboutPage",
        to: [{ type: "page" }],
        options: { filter: 'visibility.audience == "everyone"' },
      }),
      expect.objectContaining({
        name: "homeMembershipText",
        placeholder: HOME_PAGE_TEXT.membership,
      }),
    ]);
  });

  it("starts Site settings with the board's benefits table", async () => {
    expect(BOARD_BENEFITS).toHaveLength(11);
    expect(BOARD_BENEFITS.find((row) => row._key === "sponsor-discount")).toMatchObject({
      benefit: "10% off paid Society events and other paid items",
      levels: ["sponsor"],
    });
    // Every level sees booking contacts and posts gigs; only Artist has the listing (decision 0041).
    expect(BOARD_BENEFITS.find((row) => row._key === "artist-directory")?.levels).toEqual([
      "artist",
    ]);
    for (const key of ["directory", "gigs"]) {
      expect(BOARD_BENEFITS.find((row) => row._key === key)?.levels, key).toEqual(
        MEMBERSHIP_LEVELS.map((level) => level.value),
      );
    }
    expect(
      await errors({
        _id: "drafts.siteSettings",
        _type: "siteSettings",
        membershipBenefits: BOARD_BENEFITS,
      }),
    ).toEqual([]);
  });
});
