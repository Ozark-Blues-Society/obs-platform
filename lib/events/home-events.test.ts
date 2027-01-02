import { describe, expect, it } from "vitest";
import { HOME_UPCOMING_COUNT, homeEvents, nextUpProps } from "./home-events";
import type { EventOccurrence } from "./load";

function occurrence(
  eventId: string,
  startsAt: string,
  fields: Partial<EventOccurrence> = {},
): EventOccurrence {
  return {
    key: `${eventId}@${startsAt}`,
    eventId,
    href: `/events/${eventId}`,
    slug: eventId,
    title: `The ${eventId}`,
    startsAt,
    category: null,
    categoryTitle: null,
    repeats: null,
    membersOnly: false,
    locked: false,
    venue: "Old Mill Music Hall",
    address: null,
    priceText: null,
    memberPrice: null,
    postedBy: "society",
    ...fields,
  };
}

// Each event once, soonest first, as loadUpcomingEvents gives them with eachEventOnce.
const JAM = occurrence("jam", "2026-12-09T01:00:00.000Z", { repeats: "weekly" });
const CONCERT = occurrence("concert", "2026-12-10T02:00:00.000Z");
const MONTHLY = occurrence("monthly-jam", "2026-12-11T01:00:00.000Z", { repeats: "monthly" });
const SOCIAL = occurrence("social", "2026-12-12T23:00:00.000Z", {
  membersOnly: true,
  locked: true,
  venue: null,
});
const WORKSHOP = occurrence("workshop", "2027-01-09T19:00:00.000Z");

const ids = (events: readonly EventOccurrence[]) => events.map((event) => event.eventId);

describe("homeEvents", () => {
  it("puts the soonest event that doesn't repeat in Next up, and the next three others below", () => {
    const { nextUp, upcoming } = homeEvents([JAM, CONCERT, MONTHLY, SOCIAL, WORKSHOP]);

    expect(nextUp).toBe(CONCERT);
    // The weekly jam is listed once, before the concert it comes before; the concert isn't again.
    expect(ids(upcoming)).toEqual(["jam", "monthly-jam", "social"]);
    expect(HOME_UPCOMING_COUNT).toBe(3);
  });

  it("puts the soonest repeating event in Next up when every event repeats", () => {
    const { nextUp, upcoming } = homeEvents([JAM, MONTHLY]);
    expect(nextUp).toBe(JAM);
    expect(ids(upcoming)).toEqual(["monthly-jam"]);
  });

  it("can put a members-only event in Next up", () => {
    expect(homeEvents([JAM, SOCIAL, WORKSHOP]).nextUp).toBe(SOCIAL);
  });

  it("lists fewer when fewer events are coming, and nothing with none", () => {
    expect(ids(homeEvents([CONCERT, WORKSHOP]).upcoming)).toEqual(["workshop"]);
    expect(homeEvents([CONCERT]).upcoming).toEqual([]);
    expect(homeEvents([])).toEqual({ nextUp: undefined, upcoming: [] });
  });

  it("lists as many as asked", () => {
    expect(ids(homeEvents([JAM, CONCERT, MONTHLY, SOCIAL, WORKSHOP], 4).upcoming)).toEqual([
      "jam",
      "monthly-jam",
      "social",
      "workshop",
    ]);
  });
});

describe("nextUpProps", () => {
  it("gives the panel the event's title, page, start and venue", () => {
    expect(nextUpProps(CONCERT)).toEqual({
      title: "The concert",
      href: "/events/concert",
      startsAt: "2026-12-10T02:00:00.000Z",
      membersOnly: false,
      venue: "Old Mill Music Hall",
    });
  });

  it("says a locked event's place is for members, and marks a members-only one", () => {
    expect(nextUpProps(SOCIAL)).toMatchObject({
      membersOnly: true,
      venue: "Location visible to members",
    });
    // A member who may see it gets the venue, still marked members only.
    expect(nextUpProps({ ...SOCIAL, locked: false, venue: "The Hidden Hall" })).toMatchObject({
      membersOnly: true,
      venue: "The Hidden Hall",
    });
    // An event without a venue just has none.
    expect(nextUpProps({ ...CONCERT, venue: null }).venue).toBeUndefined();
  });
});
