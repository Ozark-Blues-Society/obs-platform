import { describe, expect, it } from "vitest";
import {
  DESCRIPTION_MAX_LENGTH,
  GIG_MESSAGES,
  MAX_PHOTO_BYTES,
  NEW_VENUE,
  checkGig,
  checkPhoto,
  sniffPhotoType,
  type GigDraft,
  type PhotoFacts,
} from "./gig-state";

// Noon in Central Time (CST, UTC-6) on Tuesday, December 1, 2026.
const NOW = new Date("2026-12-01T18:00:00Z");

const DRAFT: GigDraft = {
  title: "The Mavis Crane Band",
  date: "2026-12-04",
  time: "20:00",
  venue: "venue-old-mill",
  price: "$10 at the door",
  description: "Hill-country grooves and slide guitar. Doors at 7.",
  photoAlt: "",
};

const PHOTO: PhotoFacts = { size: 120_000, type: "image/jpeg" };

const check = (changes: GigDraft = {}, photo: PhotoFacts = null, now = NOW) =>
  checkGig({ ...DRAFT, ...changes }, photo, now);

const problem = (changes: GigDraft, photo: PhotoFacts = null) => {
  const result = check(changes, photo);
  return "field" in result ? [result.field, result.message] : "accepted";
};

describe("checkGig", () => {
  it("accepts a complete gig and works out its start in Central Time", () => {
    expect(check()).toEqual({
      gig: {
        title: "The Mavis Crane Band",
        date: "2026-12-04",
        // 8 PM CST is 2 AM the next day in UTC.
        start: "2026-12-05T02:00:00.000Z",
        venue: { kind: "listed", id: "venue-old-mill" },
        price: "$10 at the door",
        description: "Hill-country grooves and slide guitar. Doors at 7.",
        photoAlt: null,
      },
    });
  });

  it("follows the Society's clocks across daylight saving time", () => {
    const start = (date: string, time: string) => {
      const result = check({ date, time });
      return "gig" in result ? result.gig.start : result.message;
    };
    // Clocks go forward on March 14, 2027: 8 PM that evening is CDT (UTC-5).
    expect(start("2027-03-13", "20:00")).toBe("2027-03-14T02:00:00.000Z");
    expect(start("2027-03-14", "20:00")).toBe("2027-03-15T01:00:00.000Z");
    expect(start("2027-07-04", "19:30")).toBe("2027-07-05T00:30:00.000Z");
    // A time input may add zero seconds.
    expect(start("2026-12-04", "20:00:00")).toBe("2026-12-05T02:00:00.000Z");
  });

  it("tidies what was typed: one-line fields on one line, line breaks kept in the description", () => {
    const result = check({
      title: "  The Mavis\n Crane   Band ",
      price: "  $10 \t at the door ",
      description: "\r\n Doors at 7.\r\nShow at 8.\r\n\r\nAll ages. \n",
    });
    expect(result).toMatchObject({
      gig: {
        title: "The Mavis Crane Band",
        price: "$10 at the door",
        description: "Doors at 7.\nShow at 8.\n\nAll ages.",
      },
    });
  });

  it("takes a gig without a price", () => {
    expect(check({ price: "   " })).toMatchObject({ gig: { price: null } });
    expect(check({ price: undefined })).toMatchObject({ gig: { price: null } });
  });

  it("checks the fields in the order the form shows them", () => {
    const everythingWrong: GigDraft = {
      title: "",
      date: "",
      time: "",
      venue: "",
      price: "x".repeat(61),
      description: "",
      photoAlt: "",
    };
    const order: string[] = [];
    const draft = { ...everythingWrong };
    for (let i = 0; i < 10; i++) {
      const result = checkGig(draft, PHOTO, NOW);
      if (!("field" in result)) break;
      order.push(result.field);
      Object.assign(draft, { [result.field]: DRAFT[result.field as keyof GigDraft] ?? "x" });
      if (result.field === "photoAlt") draft.photoAlt = "The band on stage";
    }
    expect(order).toEqual(["title", "date", "time", "venue", "price", "description", "photoAlt"]);
  });

  it.each([
    [{ title: "" }, "title", GIG_MESSAGES.titleMissing],
    [{ title: " \n\t " }, "title", GIG_MESSAGES.titleMissing],
    [{ title: 42 }, "title", GIG_MESSAGES.titleMissing],
    [{ title: "x".repeat(101) }, "title", GIG_MESSAGES.titleTooLong],
    [{ date: "" }, "date", GIG_MESSAGES.dateMissing],
    [{ date: "2026-02-30" }, "date", GIG_MESSAGES.dateInvalid],
    [{ date: "2026-13-01" }, "date", GIG_MESSAGES.dateInvalid],
    [{ date: "12/04/2026" }, "date", GIG_MESSAGES.dateInvalid],
    [{ date: "2026-12-4" }, "date", GIG_MESSAGES.dateInvalid],
    [{ date: "2026-11-30" }, "date", GIG_MESSAGES.datePast],
    [{ date: "2028-12-02" }, "date", GIG_MESSAGES.dateTooFar],
    [{ time: "" }, "time", GIG_MESSAGES.timeMissing],
    [{ time: "8:00" }, "time", GIG_MESSAGES.timeInvalid],
    [{ time: "24:00" }, "time", GIG_MESSAGES.timeInvalid],
    [{ time: "20:60" }, "time", GIG_MESSAGES.timeInvalid],
    [{ time: "20:00:30" }, "time", GIG_MESSAGES.timeInvalid],
    [{ time: "8 PM" }, "time", GIG_MESSAGES.timeInvalid],
    // Today, but the time has passed (it's noon in Central Time).
    [{ date: "2026-12-01", time: "11:45" }, "time", GIG_MESSAGES.timePast],
    [{ date: "2026-12-01", time: "12:00" }, "time", GIG_MESSAGES.timePast],
    [{ venue: "" }, "venue", GIG_MESSAGES.venueMissing],
    [{ venue: undefined }, "venue", GIG_MESSAGES.venueMissing],
    // Never a draft, or any other document outside the published ones.
    [{ venue: "drafts.venue-old-mill" }, "venue", GIG_MESSAGES.venueMissing],
    [{ venue: "versions.r1.venue-old-mill" }, "venue", GIG_MESSAGES.venueMissing],
    [{ venue: "-venue" }, "venue", GIG_MESSAGES.venueMissing],
    [{ venue: "venue old mill" }, "venue", GIG_MESSAGES.venueMissing],
    [{ price: "x".repeat(61) }, "price", GIG_MESSAGES.priceTooLong],
    [{ description: "" }, "description", GIG_MESSAGES.descriptionMissing],
    [{ description: "\n \n" }, "description", GIG_MESSAGES.descriptionMissing],
    [
      { description: "x".repeat(DESCRIPTION_MAX_LENGTH + 1) },
      "description",
      GIG_MESSAGES.descriptionTooLong,
    ],
  ])("refuses %o", (changes, field, message) => {
    expect(problem(changes)).toEqual([field, message]);
  });

  it("takes a gig later today, and one up to two years ahead", () => {
    expect(problem({ date: "2026-12-01", time: "12:15" })).toBe("accepted");
    expect(problem({ date: "2028-12-01" })).toBe("accepted");
    expect(problem({ title: "x".repeat(100), price: "x".repeat(60) })).toBe("accepted");
    expect(problem({ description: "x".repeat(DESCRIPTION_MAX_LENGTH) })).toBe("accepted");
  });

  describe("a venue that isn't on the list", () => {
    const venue = {
      venue: NEW_VENUE,
      venueName: " The Blue  Room ",
      venueAddress: " 12 Main Street\r\nEureka Springs ",
      venueMapUrl: " https://maps.example.com/blue-room ",
    };

    it("is taken with its name, address and map link, tidied", () => {
      expect(check(venue)).toMatchObject({
        gig: {
          venue: {
            kind: "new",
            name: "The Blue Room",
            address: "12 Main Street\nEureka Springs",
            mapUrl: "https://maps.example.com/blue-room",
          },
        },
      });
      expect(check({ ...venue, venueMapUrl: "" })).toMatchObject({
        gig: { venue: { kind: "new", mapUrl: null } },
      });
    });

    it.each([
      [{ venueName: "" }, "venueName", GIG_MESSAGES.venueNameMissing],
      [{ venueName: "x".repeat(101) }, "venueName", GIG_MESSAGES.venueNameTooLong],
      [{ venueAddress: " " }, "venueAddress", GIG_MESSAGES.venueAddressMissing],
      [{ venueAddress: "x".repeat(201) }, "venueAddress", GIG_MESSAGES.venueAddressTooLong],
      [{ venueMapUrl: "maps.example.com/x" }, "venueMapUrl", GIG_MESSAGES.venueMapUrlInvalid],
      [{ venueMapUrl: "http://maps.example.com" }, "venueMapUrl", GIG_MESSAGES.venueMapUrlInvalid],
      [{ venueMapUrl: "javascript:alert(1)" }, "venueMapUrl", GIG_MESSAGES.venueMapUrlInvalid],
      [
        { venueMapUrl: `https://maps.example.com/${"x".repeat(480)}` },
        "venueMapUrl",
        GIG_MESSAGES.venueMapUrlInvalid,
      ],
    ])("refuses %o", (changes, field, message) => {
      expect(problem({ ...venue, ...changes })).toEqual([field, message]);
    });

    it("ignores the new venue's fields when a listed venue is chosen", () => {
      expect(check({ ...venue, venue: "venue-old-mill", venueMapUrl: "nonsense" })).toMatchObject({
        gig: { venue: { kind: "listed", id: "venue-old-mill" } },
      });
    });
  });

  describe("with a photo", () => {
    it("needs the photo described, and keeps the description", () => {
      expect(problem({}, PHOTO)).toEqual(["photoAlt", GIG_MESSAGES.photoAltMissing]);
      expect(problem({ photoAlt: "x".repeat(201) }, PHOTO)).toEqual([
        "photoAlt",
        GIG_MESSAGES.photoAltTooLong,
      ]);
      expect(check({ photoAlt: " The band  on stage " }, PHOTO)).toMatchObject({
        gig: { photoAlt: "The band on stage" },
      });
    });

    it("ignores a photo description without a photo", () => {
      expect(check({ photoAlt: "The band on stage" })).toMatchObject({ gig: { photoAlt: null } });
    });

    it("checks the photo's type and size before its description", () => {
      expect(problem({}, { size: 1000, type: "image/gif" })).toEqual([
        "photo",
        GIG_MESSAGES.photoType,
      ]);
      expect(problem({}, { size: MAX_PHOTO_BYTES + 1, type: "image/png" })).toEqual([
        "photo",
        GIG_MESSAGES.photoTooBig,
      ]);
    });
  });
});

describe("checkPhoto", () => {
  it("takes a JPEG, PNG or WebP photo of up to 4 MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(checkPhoto({ size: MAX_PHOTO_BYTES, type }), type).toBeNull();
    }
    expect(MAX_PHOTO_BYTES).toBe(4 * 1024 * 1024);
  });

  it.each([
    [{ size: 1000, type: "image/heic" }, GIG_MESSAGES.photoType],
    [{ size: 1000, type: "image/svg+xml" }, GIG_MESSAGES.photoType],
    [{ size: 1000, type: "" }, GIG_MESSAGES.photoType],
    [{ size: 0, type: "image/png" }, GIG_MESSAGES.photoEmpty],
    [{ size: MAX_PHOTO_BYTES + 1, type: "image/jpeg" }, GIG_MESSAGES.photoTooBig],
  ])("refuses %o", (photo, message) => {
    expect(checkPhoto(photo)).toBe(message);
  });

  it("says how big a photo may be", () => {
    expect(GIG_MESSAGES.photoTooBig).toBe("That photo is over 4 MB. Choose a smaller one.");
  });
});

describe("sniffPhotoType", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  const text = (value: string) => new TextEncoder().encode(value);

  it("tells JPEG, PNG and WebP images by their first bytes", () => {
    expect(sniffPhotoType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10))).toBe("image/jpeg");
    expect(sniffPhotoType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(
      "image/png",
    );
    expect(sniffPhotoType(text("RIFF\x24\x00\x00\x00WEBPVP8 "))).toBe("image/webp");
  });

  it("refuses anything else, whatever its name says", () => {
    expect(sniffPhotoType(text("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffPhotoType(text("GIF89a"))).toBeNull();
    expect(sniffPhotoType(text("RIFF\x24\x00\x00\x00WAVEfmt "))).toBeNull();
    expect(sniffPhotoType(bytes(0xff, 0xd8))).toBeNull();
    expect(sniffPhotoType(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull();
    expect(sniffPhotoType(bytes())).toBeNull();
  });
});
