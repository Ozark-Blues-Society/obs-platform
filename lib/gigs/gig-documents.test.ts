import { describe, expect, it } from "vitest";
import { descriptionBlocks, gigDrafts, gigSlug, venueSlug } from "./gig-documents";
import type { GigDetails } from "./gig-state";

const PROFILE_ID = "00000000-0000-4000-8100-000000000019";
const MEMBER = { profileId: PROFILE_ID, name: "Marcus Lane", directorOf: null };
const IDS = {
  event: "8a6f0f7e-2d1c-4b8e-9f3a-1c2d3e4f5a6b",
  venue: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e",
};

const GIG: GigDetails = {
  title: "The Mavis Crane Band",
  date: "2026-12-04",
  start: "2026-12-05T02:00:00.000Z",
  venue: { kind: "listed", id: "venue-old-mill" },
  price: "$10 at the door",
  description: "Hill-country grooves.\nSlide guitar.\n\nDoors at 7.",
  photoAlt: null,
};

/** Every _id and _ref in a value, however deep. */
function idsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(idsIn);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    (key === "_id" || key === "_ref") && typeof inner === "string" ? [inner] : idsIn(inner),
  );
}

describe("gigDrafts", () => {
  it("makes an unpublished event, waiting for an editor, with who sent it", () => {
    const { event, venue } = gigDrafts({ gig: GIG, submitter: MEMBER, ids: IDS, photo: null });
    expect(venue).toBeNull();
    expect(event).toEqual({
      _id: `drafts.${IDS.event}`,
      _type: "event",
      // A member's own gig: nothing says a venue's director sent it.
      submittedBy: { profileId: PROFILE_ID, name: "Marcus Lane" },
      submissionStatus: "pending",
      title: "The Mavis Crane Band",
      slug: { _type: "slug", current: "the-mavis-crane-band-2026-12-04" },
      start: "2026-12-05T02:00:00.000Z",
      recurrence: { frequency: "none" },
      venue: { _type: "reference", _ref: "venue-old-mill" },
      category: "concert",
      priceText: "$10 at the door",
      visibility: { _type: "visibility", audience: "everyone" },
      body: [
        {
          _type: "block",
          _key: "p0",
          style: "normal",
          markDefs: [],
          children: [
            { _type: "span", _key: "p0s", text: "Hill-country grooves.\nSlide guitar.", marks: [] },
          ],
        },
        {
          _type: "block",
          _key: "p1",
          style: "normal",
          markDefs: [],
          children: [{ _type: "span", _key: "p1s", text: "Doors at 7.", marks: [] }],
        },
      ],
    });
  });

  it("marks an event from a venue's director with the venue, without holding on to it", () => {
    const own = gigDrafts({ gig: GIG, submitter: MEMBER, ids: IDS, photo: null });
    const { event, venue } = gigDrafts({
      gig: GIG,
      submitter: { ...MEMBER, directorOf: "venue-old-mill" },
      ids: IDS,
      photo: null,
    });
    // Weak, so the marker alone never keeps an editor from deleting the venue.
    expect(event).toEqual({
      ...own.event,
      submittedBy: {
        profileId: PROFILE_ID,
        name: "Marcus Lane",
        directorOf: { _type: "reference", _ref: "venue-old-mill", _weak: true },
      },
    });
    expect(venue).toBeNull();
  });

  it("makes a new venue a draft too, which the event points at weakly until it's published", () => {
    const gig: GigDetails = {
      ...GIG,
      venue: {
        kind: "new",
        name: "The Blue Room",
        address: "12 Main Street\nEureka Springs",
        mapUrl: "https://maps.example.com/blue-room",
      },
    };
    const { event, venue } = gigDrafts({ gig, submitter: MEMBER, ids: IDS, photo: null });
    expect(venue).toEqual({
      _id: `drafts.${IDS.venue}`,
      _type: "venue",
      name: "The Blue Room",
      // Its page's web address (backlog V-3), from the name the member typed.
      slug: { _type: "slug", current: "the-blue-room" },
      address: "12 Main Street\nEureka Springs",
      mapUrl: "https://maps.example.com/blue-room",
    });
    // The reference names the venue's published ID, as the Studio's do.
    expect(event.venue).toEqual({
      _type: "reference",
      _ref: IDS.venue,
      _weak: true,
      _strengthenOnPublish: { type: "venue" },
    });

    const noMap = gigDrafts({
      gig: { ...gig, venue: { ...gig.venue, mapUrl: null } as GigDetails["venue"] },
      submitter: MEMBER,
      ids: IDS,
      photo: null,
    });
    expect(noMap.venue).not.toHaveProperty("mapUrl");
  });

  it("only ever writes drafts: every document ID starts with drafts.", () => {
    const gig: GigDetails = {
      ...GIG,
      venue: { kind: "new", name: "The Blue Room", address: "Eureka Springs", mapUrl: null },
    };
    const { event, venue } = gigDrafts({ gig, submitter: MEMBER, ids: IDS, photo: null });
    for (const doc of [event, venue]) expect(doc?._id).toMatch(/^drafts\./);
    // Nothing points at a draft: references name what will be published.
    expect(idsIn(event).filter((id) => id !== event._id)).toEqual([IDS.venue]);
  });

  it("adds the photo with the member's description of it", () => {
    const { event } = gigDrafts({
      gig: { ...GIG, photoAlt: "The band on stage" },
      submitter: MEMBER,
      ids: IDS,
      photo: { assetId: "image-0a1b2c-1600x900-jpg", alt: "The band on stage" },
    });
    expect(event.image).toEqual({
      _type: "image",
      asset: { _type: "reference", _ref: "image-0a1b2c-1600x900-jpg" },
      alt: "The band on stage",
    });
  });

  it("leaves the price out when there is none", () => {
    const { event } = gigDrafts({
      gig: { ...GIG, price: null },
      submitter: MEMBER,
      ids: IDS,
      photo: null,
    });
    expect(event).not.toHaveProperty("priceText");
  });
});

describe("gigSlug", () => {
  it("makes a web address the Studio accepts, from the title and the date", () => {
    expect(gigSlug("Delta Night: The Mavis Crane Band!", "2026-12-04")).toBe(
      "delta-night-the-mavis-crane-band-2026-12-04",
    );
    expect(gigSlug("Café Blues & BBQ", "2027-01-09")).toBe("cafe-blues-and-bbq-2027-01-09");
    expect(gigSlug("  --Jam--  ", "2027-01-09")).toBe("jam-2027-01-09");
    expect(gigSlug("🎸🎶", "2027-01-09")).toBe("2027-01-09");
  });

  it("keeps it to the schema's 96 characters, without a dash before the date's", () => {
    const slug = gigSlug(`${"word ".repeat(30)}end`, "2027-01-09");
    expect(slug.length).toBeLessThanOrEqual(96);
    expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(slug.endsWith("-2027-01-09")).toBe(true);
    const long = gigSlug("x".repeat(200), "2027-01-09");
    expect(long).toBe(`${"x".repeat(85)}-2027-01-09`);
  });
});

describe("venueSlug", () => {
  it("makes a venue's web address from its name, as the Studio's slug rule wants", () => {
    expect(venueSlug("The Blue Room")).toBe("the-blue-room");
    expect(venueSlug("  Café Brûlé & Bar!  ")).toBe("cafe-brule-and-bar");
    expect(venueSlug("Riverbend Public Library, Room B")).toBe("riverbend-public-library-room-b");
    expect(venueSlug("Joe's Juke Joint")).toBe("joe-s-juke-joint");
  });

  it("stays within 96 characters, never ends with a hyphen, and is never empty", () => {
    const long = venueSlug(`${"Blues ".repeat(20)}Hall`);
    expect(long.length).toBeLessThanOrEqual(96);
    expect(long).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(venueSlug("!!!")).toBe("venue");
    expect(venueSlug("🎸🎶")).toBe("venue");
  });
});

describe("descriptionBlocks", () => {
  it("makes a paragraph of each part between blank lines", () => {
    expect(
      descriptionBlocks("One.\n  \nTwo,\nstill two.\n\n\n\nThree.").map((b) => b.children[0].text),
    ).toEqual(["One.", "Two,\nstill two.", "Three."]);
  });
});
