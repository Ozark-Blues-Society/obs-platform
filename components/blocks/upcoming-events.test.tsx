import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventOccurrence } from "@/lib/events/load";
import { UpcomingEvents } from "./upcoming-events";

const mocks = vi.hoisted(() => ({
  connection: vi.fn<() => Promise<void>>(),
  loadUpcomingEvents:
    vi.fn<
      (
        now: Date,
        options: { count?: number; eachEventOnce?: boolean },
      ) => Promise<EventOccurrence[]>
    >(),
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
// P-2's events loader, tested in lib/events/load.test.ts.
vi.mock("@/lib/events/load", () => ({ loadUpcomingEvents: mocks.loadUpcomingEvents }));

type Required = Pick<EventOccurrence, "eventId" | "slug" | "title" | "startsAt">;

function occurrence(fields: Required & Partial<EventOccurrence>): EventOccurrence {
  return {
    key: `${fields.eventId}@${fields.startsAt}`,
    href: `/events/${fields.slug}`,
    category: null,
    categoryTitle: null,
    repeats: null,
    membersOnly: false,
    locked: false,
    venue: null,
    address: null,
    priceText: null,
    memberPrice: null,
    postedBy: "society",
    ...fields,
  };
}

const JAM = occurrence({
  eventId: "event-open-jam",
  slug: "open-jam",
  title: "Tuesday Open Jam",
  startsAt: "2026-12-02T01:00:00.000Z",
  category: "jam",
  categoryTitle: "Jam",
  repeats: "weekly",
  venue: "The Riverside Tap",
  priceText: "Free",
});

const CONCERT = occurrence({
  eventId: "event-delta-night",
  slug: "delta-night",
  title: "Delta Night",
  startsAt: "2026-12-05T02:00:00.000Z",
  category: "concert",
  categoryTitle: "Concert",
  venue: "Old Mill Music Hall",
  priceText: "$15",
  memberPrice: "$10",
});

// For members only, and this viewer may not see it: the loader sends no venue.
const SOCIAL = occurrence({
  eventId: "event-holiday-social",
  slug: "holiday-social",
  title: "Members' Holiday Social",
  startsAt: "2026-12-13T00:00:00.000Z",
  categoryTitle: "Society",
  membersOnly: true,
  locked: true,
});

describe("UpcomingEvents", () => {
  beforeEach(() => {
    mocks.connection.mockReset().mockResolvedValue(undefined);
    mocks.loadUpcomingEvents.mockReset();
  });

  it("lists the next events from the calendar, soonest first, each at its next date", async () => {
    mocks.loadUpcomingEvents.mockResolvedValueOnce([JAM, CONCERT, SOCIAL]);
    render(await UpcomingEvents({ heading: "Upcoming shows", count: 4 }));

    expect(mocks.loadUpcomingEvents).toHaveBeenCalledWith(expect.any(Date), {
      count: 4,
      eachEventOnce: true,
    });
    expect(screen.getByRole("heading", { level: 2, name: "Upcoming shows" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Full calendar/ })).toHaveAttribute("href", "/events");

    const cards = screen.getAllByRole("article");
    expect(
      cards.map((card) => within(card).getByRole("heading", { level: 3 }).textContent),
    ).toEqual(["Tuesday Open Jam", "Delta Night", "Members' Holiday Social"]);
    const [jam, concert, social] = cards;
    expect(within(jam).getByRole("link", { name: "Tuesday Open Jam" })).toHaveAttribute(
      "href",
      "/events/open-jam",
    );
    expect(jam.querySelector("time")).toHaveAttribute("dateTime", JAM.startsAt);
    expect(jam).toHaveTextContent("Weekly");
    expect(jam).toHaveTextContent("Jam");
    expect(jam).toHaveTextContent("The Riverside Tap");
    expect(concert).toHaveTextContent("$15 · Members $10");
    expect(concert).not.toHaveTextContent("Members only");

    // The locked event is marked, and its place is for members.
    expect(social).toHaveTextContent("Members only");
    expect(social).toHaveTextContent("Location visible to members");
  });

  it("reads the clock only once the render is at request time", async () => {
    let atRequestTime!: () => void;
    mocks.connection.mockReturnValueOnce(new Promise<void>((resolve) => (atRequestTime = resolve)));
    mocks.loadUpcomingEvents.mockResolvedValueOnce([]);

    const rendering = UpcomingEvents({ heading: "Upcoming shows", count: 3 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(mocks.loadUpcomingEvents).not.toHaveBeenCalled();

    const released = Date.now();
    atRequestTime();
    render(await rendering);
    const [now] = mocks.loadUpcomingEvents.mock.calls[0];
    expect(now.getTime()).toBeGreaterThanOrEqual(released);
  });

  it("says so when nothing is coming up", async () => {
    mocks.loadUpcomingEvents.mockResolvedValueOnce([]);
    render(await UpcomingEvents({ heading: "Upcoming shows", count: 3 }));
    expect(screen.getByRole("heading", { level: 2, name: "Upcoming shows" })).toBeInTheDocument();
    expect(screen.getByText(/Nothing on the calendar yet/)).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });
});
