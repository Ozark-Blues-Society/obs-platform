// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { monthRange } from "@/lib/society-time";
import { listQuery } from "@/sanity/content/gated-query";

const mocks = vi.hoisted(() => ({ listGatedItems: vi.fn(), directoryPhotos: vi.fn() }));
vi.mock("@/sanity/content", () => ({ listGatedItems: mocks.listGatedItems }));
vi.mock("@/lib/artists/directory", () => ({ directoryPhotos: mocks.directoryPhotos }));

const {
  EVENT_LIST_CONTENT,
  EVENT_WINDOW_FILTER,
  VENUE_EVENTS_FILTER,
  loadEventOccurrences,
  loadUpcomingEvents,
  loadVenueEvents,
} = await import("./load");

/** Appends an invisible edit marker, as Sanity's stega encoding does in a preview. */
function withEditMarker(text: string): string {
  const digits = [0x200b, 0x200c, 0x200d, 0xfeff].map((code) => String.fromCharCode(code));
  const bytes = new TextEncoder().encode(JSON.stringify({ origin: "sanity.io", href: "/studio" }));
  const marker = [...bytes]
    .map((byte) => [6, 4, 2, 0].map((shift) => digits[(byte >> shift) & 3]).join(""))
    .join("");
  return `${text}${digits[0].repeat(4)}${marker}`;
}

/** An event as sanity/content's listGatedItems returns it. */
function listed(id: string, fields: Record<string, unknown> = {}, locked = false) {
  return {
    _id: id,
    _type: "event",
    slug: id,
    visibility: { audience: locked ? "members" : "everyone", levels: [] },
    access: locked ? { allowed: false, reason: "sign-in" } : { allowed: true },
    title: `Event ${id}`,
    start: "2026-12-05T02:00:00Z",
    recurrence: { frequency: "none" },
    category: "concert",
    priceText: "$15",
    memberPrice: "$10",
    postedByMember: false,
    content: locked
      ? null
      : { venue: { name: "Old Mill Music Hall", address: "410 Mill Street, Riverbend" } },
    ...fields,
  };
}

const DECEMBER = monthRange("2026-12");

/** An Artist member whose listing is in the directory with a photo, and a member who has none. */
const ARTIST = "0a0a0a0a-0000-4000-8000-000000000001";
const NO_LISTING = "0a0a0a0a-0000-4000-8000-000000000002";
const PHOTO = { src: "/artists/listing-1/photo?v=1", alt: "Photo of Night Owls" };

beforeEach(() => {
  mocks.listGatedItems.mockReset();
  mocks.listGatedItems.mockResolvedValue([]);
  mocks.directoryPhotos.mockReset();
  mocks.directoryPhotos.mockResolvedValue(new Map([[ARTIST, PHOTO]]));
});

describe("the window filter", () => {
  // Run with groq-js, Sanity's own GROQ engine: which events December 2026 asks Sanity for.
  const event = (id: string, start: unknown, recurrence?: object) => ({
    _id: id,
    _type: "event",
    start,
    recurrence,
  });
  const dataset = [
    event("one-off-in", "2026-12-12T02:00:00Z", { frequency: "none" }),
    event("one-off-at-start", DECEMBER.start.toISOString()),
    event("one-off-at-end", DECEMBER.end.toISOString()),
    event("one-off-before", "2026-11-28T02:00:00Z"),
    event("weekly-ongoing", "2026-09-01T00:00:00Z", { frequency: "weekly", until: "2027-03-31" }),
    event("weekly-to-first", "2026-09-01T00:00:00Z", { frequency: "weekly", until: "2026-12-01" }),
    event("weekly-ended", "2026-09-01T00:00:00Z", { frequency: "weekly", until: "2026-11-30" }),
    event("weekly-no-last-date", "2026-09-01T00:00:00Z", { frequency: "weekly" }),
    event("monthly-ongoing", "2026-01-02T01:00:00Z", { frequency: "monthly", until: "2027-01-31" }),
    event("not-repeating-earlier", "2026-09-01T00:00:00Z", {
      frequency: "none",
      until: "2027-01-31",
    }),
    event("weekly-later", "2027-01-05T00:00:00Z", { frequency: "weekly", until: "2027-03-31" }),
    event("no-start", undefined, { frequency: "weekly" }),
  ];

  it("asks for events that start in the month, and repeating ones still going", async () => {
    const query = `*[_type == "event" && (${EVENT_WINDOW_FILTER})]._id`;
    const params = {
      from: DECEMBER.start.toISOString(),
      to: DECEMBER.end.toISOString(),
      fromDate: "2026-12-01",
    };
    const ids = await (await evaluate(parse(query), { dataset, params })).get();
    expect([...ids].sort()).toEqual([
      "monthly-ongoing",
      "one-off-at-start",
      "one-off-in",
      "weekly-no-last-date",
      "weekly-ongoing",
      "weekly-to-first",
    ]);
  });
});

describe("loadEventOccurrences", () => {
  it("reads events through sanity/content, venue and sender in the members-only part", async () => {
    await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(mocks.listGatedItems).toHaveBeenCalledWith("event", EVENT_LIST_CONTENT, {
      filter: EVENT_WINDOW_FILTER,
      order: "start asc",
      params: {
        from: "2026-12-01T06:00:00.000Z",
        to: "2027-01-01T06:00:00.000Z",
        fromDate: "2026-12-01",
      },
    });
    expect(EVENT_LIST_CONTENT).toBe(
      '{ "venue": venue->{ name, address }, "sentBy": select(!defined(submittedBy.directorOf) => submittedBy.profileId) }',
    );
  });

  it("lists every date in the window, earliest first, each with its own key", async () => {
    mocks.listGatedItems.mockResolvedValue([
      listed("revue", { start: "2026-12-11T01:30:00Z", category: "concert" }),
      listed("jam", {
        start: "2026-11-25T01:00:00Z", // Tuesdays at 7 PM
        recurrence: { frequency: "weekly", until: "2026-12-15" },
        category: "jam",
        priceText: "Free",
        memberPrice: null,
        postedByMember: true,
      }),
    ]);
    const dates = await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(dates.map((date) => [date.key, date.startsAt])).toEqual([
      ["jam@2026-12-02T01:00:00.000Z", "2026-12-02T01:00:00.000Z"],
      ["jam@2026-12-09T01:00:00.000Z", "2026-12-09T01:00:00.000Z"],
      ["revue@2026-12-11T01:30:00.000Z", "2026-12-11T01:30:00.000Z"],
      ["jam@2026-12-16T01:00:00.000Z", "2026-12-16T01:00:00.000Z"],
    ]);
    expect(dates[0]).toEqual({
      key: "jam@2026-12-02T01:00:00.000Z",
      eventId: "jam",
      href: "/events/jam",
      slug: "jam",
      title: "Event jam",
      startsAt: "2026-12-02T01:00:00.000Z",
      category: "jam",
      categoryTitle: "Jam",
      repeats: "weekly",
      membersOnly: false,
      locked: false,
      venue: "Old Mill Music Hall",
      address: "410 Mill Street, Riverbend",
      priceText: "Free",
      memberPrice: null,
      postedBy: "member",
    });
    expect(dates[2]).toMatchObject({ eventId: "revue", postedBy: "society" });
  });

  it("gives a locked event no venue or address, and marks it", async () => {
    mocks.listGatedItems.mockResolvedValue([listed("social", {}, true)]);
    const [date] = await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(date).toMatchObject({
      membersOnly: true,
      locked: true,
      venue: null,
      address: null,
      postedBy: "society",
      title: "Event social",
    });
  });

  it("marks a members-only event the viewer may see, venue and all", async () => {
    mocks.listGatedItems.mockResolvedValue([
      { ...listed("meeting"), visibility: { audience: "members", levels: [] } },
    ]);
    const [date] = await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(date).toMatchObject({ membersOnly: true, locked: false, venue: "Old Mill Music Hall" });
  });

  it("reads a preview's values without their edit markers, and keeps them on the text", async () => {
    const title = withEditMarker("Winter Blues Revue");
    mocks.listGatedItems.mockResolvedValue([
      listed("revue", {
        title,
        category: withEditMarker("workshop"),
        start: "2026-11-25T01:00:00Z",
        recurrence: { frequency: withEditMarker("weekly"), until: withEditMarker("2026-12-08") },
      }),
    ]);
    const dates = await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(dates.map((date) => date.startsAt)).toEqual([
      "2026-12-02T01:00:00.000Z",
      "2026-12-09T01:00:00.000Z", // Tuesday, December 8: the last date
    ]);
    expect(dates[0]).toMatchObject({ title, category: "workshop", repeats: "weekly" });
  });

  it("skips an event without a start, and names one without a title", async () => {
    mocks.listGatedItems.mockResolvedValue([
      listed("draft", { start: undefined }),
      listed("untitled", { title: "  ", category: undefined, priceText: "" }),
    ]);
    const dates = await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(dates).toHaveLength(1);
    expect(dates[0]).toMatchObject({
      eventId: "untitled",
      title: "Untitled event",
      category: null,
      categoryTitle: null,
      priceText: null,
    });
  });
});

describe("the photos of the artists who sent the events", () => {
  const sent = (id: string, sentBy: unknown) =>
    listed(id, { postedByMember: true, content: { venue: null, sentBy } });

  it("shows an act's photo on every date of its event, and never says which member it is", async () => {
    mocks.listGatedItems.mockResolvedValue([
      {
        ...sent("residency", ARTIST),
        start: "2026-12-02T01:00:00Z",
        recurrence: { frequency: "weekly", until: "2026-12-08" },
      },
      sent("solo", NO_LISTING),
      listed("concert"),
    ]);
    const dates = await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(dates.map(({ eventId, artistPhoto }) => [eventId, artistPhoto])).toEqual([
      ["residency", PHOTO],
      ["concert", undefined],
      ["solo", undefined],
      ["residency", PHOTO],
    ]);
    // The dates go to the browser.
    expect(JSON.stringify(dates)).not.toContain(ARTIST);
    expect(JSON.stringify(dates)).not.toContain(NO_LISTING);
  });

  it("finds the act in a preview too, where text carries edit markers", async () => {
    mocks.listGatedItems.mockResolvedValue([sent("gig", withEditMarker(ARTIST))]);
    const [date] = await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(date.artistPhoto).toEqual(PHOTO);
  });

  it("doesn't look for photos when no member sent an event", async () => {
    mocks.listGatedItems.mockResolvedValue([listed("concert"), listed("social", {}, true)]);
    await loadEventOccurrences(DECEMBER.start, DECEMBER.end);
    expect(mocks.directoryPhotos).not.toHaveBeenCalled();
  });

  it("leaves them out of the upcoming lists that don't ask", async () => {
    mocks.listGatedItems.mockResolvedValue([sent("gig", ARTIST)]);
    const now = new Date("2026-12-01T15:00:00Z");
    const [without] = await loadUpcomingEvents(now, { eachEventOnce: true });
    expect(without).not.toHaveProperty("artistPhoto");
    expect(mocks.directoryPhotos).not.toHaveBeenCalled();
    const [asked] = await loadUpcomingEvents(now, { eachEventOnce: true, artistPhotos: true });
    expect(asked.artistPhoto).toEqual(PHOTO);
  });

  it("asks Sanity who sent a gig, not a director's event or one the viewer can't open", async () => {
    // The query sanity/content sends, run with groq-js, Sanity's own GROQ engine.
    const event = (id: string, submittedBy?: object, audience = "everyone") => ({
      _id: id,
      _type: "event",
      slug: { _type: "slug", current: id },
      visibility: { audience },
      ...(submittedBy && { submittedBy: { name: "Sam Rivers", ...submittedBy } }),
    });
    const dataset = [
      event("gig", { profileId: ARTIST }),
      event("members-gig", { profileId: ARTIST }, "members"),
      event("director", { profileId: ARTIST, directorOf: { _type: "reference", _ref: "venue" } }),
      event("former-member"),
    ];
    const query = parse(listQuery("event", EVENT_LIST_CONTENT));
    const senders = async (memberLevel: string | null) => {
      const found = await (await evaluate(query, { dataset, params: { memberLevel } })).get();
      expect(JSON.stringify(found)).not.toContain("Sam Rivers");
      return found.map((each: { slug: string; content: { sentBy: unknown } | null }) => [
        each.slug,
        each.content && each.content.sentBy,
      ]);
    };
    const gigs = [
      ["gig", ARTIST],
      ["members-gig", null],
      ["director", null],
      ["former-member", null],
    ];
    expect(await senders(null)).toEqual(gigs);
    gigs[1] = ["members-gig", ARTIST];
    expect(await senders("individual")).toEqual(gigs);
  });
});

describe("loadUpcomingEvents", () => {
  const jam = listed("jam", {
    start: "2026-11-25T01:00:00Z", // Tuesdays at 7 PM
    recurrence: { frequency: "weekly", until: "2027-02-23" },
    category: "jam",
  });
  const revue = listed("revue", { start: "2026-12-11T01:30:00Z" }); // Thursday, December 10

  it("asks Sanity the same question all day: from midnight less two hours, for a year", async () => {
    await loadUpcomingEvents(new Date("2026-12-01T15:00:00Z"));
    await loadUpcomingEvents(new Date("2026-12-02T05:59:00Z")); // 11:59 PM the same day
    const asked = mocks.listGatedItems.mock.calls.map((call) => call[2].params);
    expect(asked[0]).toEqual({
      from: "2026-12-01T04:00:00.000Z",
      to: "2027-12-01T06:00:00.000Z",
      fromDate: "2026-11-30",
    });
    expect(asked[1]).toEqual(asked[0]);
  });

  it("drops the dates that are over and keeps one in progress", async () => {
    mocks.listGatedItems.mockResolvedValue([jam, revue]);
    // 8:30 PM on Tuesday, December 8: that evening's jam started at 7 and runs to 9.
    const dates = await loadUpcomingEvents(new Date("2026-12-09T02:30:00Z"), { count: 3 });
    expect(dates.map((date) => date.key)).toEqual([
      "jam@2026-12-09T01:00:00.000Z",
      "revue@2026-12-11T01:30:00.000Z",
      "jam@2026-12-16T01:00:00.000Z",
    ]);
  });

  it("can keep each event's next date only, and keep all of them", async () => {
    mocks.listGatedItems.mockResolvedValue([jam, revue]);
    const now = new Date("2026-12-01T15:00:00Z");
    const once = await loadUpcomingEvents(now, { eachEventOnce: true });
    expect(once.map((date) => date.key)).toEqual([
      "jam@2026-12-02T01:00:00.000Z",
      "revue@2026-12-11T01:30:00.000Z",
    ]);
    // The revue, and the jam's 13 Tuesdays up to its last date, February 23.
    expect(await loadUpcomingEvents(now)).toHaveLength(14);
  });
});

describe("loadVenueEvents", () => {
  const OLD_MILL = "venue-old-mill";
  const jam = listed("jam", {
    start: "2026-11-25T01:00:00Z", // Tuesdays at 7 PM
    recurrence: { frequency: "weekly", until: "2026-12-29" },
    category: "jam",
  });
  const revue = listed("revue", { start: "2026-12-11T01:30:00Z" }); // Thursday, December 10

  it("asks for the venue's events for everyone, over the same year as the upcoming lists", async () => {
    const now = new Date("2026-12-01T15:00:00Z");
    await loadVenueEvents(now, OLD_MILL);
    await loadUpcomingEvents(now);
    const [venue, upcoming] = mocks.listGatedItems.mock.calls;
    expect(venue).toEqual([
      "event",
      EVENT_LIST_CONTENT,
      {
        filter: `(${EVENT_WINDOW_FILTER}) && (${VENUE_EVENTS_FILTER})`,
        order: "start asc",
        params: { ...upcoming[2].params, venue: OLD_MILL },
      },
    ]);
    expect(VENUE_EVENTS_FILTER).toContain('visibility.audience == "everyone"');
  });

  it("lists every date, soonest first, and can stop after a few", async () => {
    mocks.listGatedItems.mockResolvedValue([jam, revue]);
    // 8:30 PM on Tuesday, December 8: that evening's jam started at 7 and runs to 9.
    const now = new Date("2026-12-09T02:30:00Z");
    expect((await loadVenueEvents(now, OLD_MILL)).map((date) => date.key)).toEqual([
      "jam@2026-12-09T01:00:00.000Z",
      "revue@2026-12-11T01:30:00.000Z",
      "jam@2026-12-16T01:00:00.000Z",
      "jam@2026-12-23T01:00:00.000Z",
      "jam@2026-12-30T01:00:00.000Z",
    ]);
    const two = await loadVenueEvents(now, OLD_MILL, { count: 2 });
    expect(two.map((date) => date.key)).toEqual([
      "jam@2026-12-09T01:00:00.000Z",
      "revue@2026-12-11T01:30:00.000Z",
    ]);
    expect(two[0]).toMatchObject({ href: "/events/jam", locked: false, membersOnly: false });
  });

  it("never finds a members-only event, or one somewhere else, whoever is asking", async () => {
    // The query sanity/content sends, run with groq-js, Sanity's own GROQ engine.
    await loadVenueEvents(new Date("2026-12-01T15:00:00Z"), OLD_MILL);
    const [[, content, { filter, order, params }]] = mocks.listGatedItems.mock.calls;
    const query = listQuery("event", content, { filter, order });
    const event = (id: string, audience: string, venue: string | null, extra: object = {}) => ({
      _id: id,
      _type: "event",
      slug: { _type: "slug", current: id },
      start: "2026-12-12T02:00:00Z",
      recurrence: { frequency: "none" },
      visibility: { audience, levels: audience === "levels" ? ["artist"] : [] },
      ...(venue && { venue: { _type: "reference", _ref: venue } }),
      ...extra,
    });
    const dataset = [
      { _id: OLD_MILL, _type: "venue", name: "Old Mill Music Hall" },
      { _id: "venue-bluebird", _type: "venue", name: "The Bluebird Lounge" },
      event("open-show", "everyone", OLD_MILL),
      event("members-social", "members", OLD_MILL),
      event("band-night", "levels", OLD_MILL),
      event("elsewhere", "everyone", "venue-bluebird"),
      event("nowhere", "everyone", null),
      event("long-gone", "everyone", OLD_MILL, { start: "2025-01-01T02:00:00Z" }),
      event("weekly-open", "everyone", OLD_MILL, {
        start: "2026-09-01T00:00:00Z",
        recurrence: { frequency: "weekly" },
      }),
    ];
    for (const memberLevel of [null, "individual", "artist", "sponsor"]) {
      const found = await (
        await evaluate(parse(query), { dataset, params: { ...params, memberLevel } })
      ).get();
      expect(
        found.map((item: { slug: string }) => item.slug),
        String(memberLevel),
      ).toEqual(["weekly-open", "open-show"]);
    }
  });
});
