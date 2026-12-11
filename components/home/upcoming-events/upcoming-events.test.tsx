import { render, screen, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventCardProps } from "@/lib/events/cards";
import type { UpcomingEventsProps } from "./shared";
import { UpcomingEventsShowBill } from "./show-bill";
import { UpcomingEventsSpotlight } from "./spotlight";
import { UpcomingEventsTickets } from "./tickets";

const CONCERT: EventCardProps = {
  title: "Delta Night: Mavis Crane Band",
  href: "/events/delta-night",
  // 02:00 UTC on Sunday, Dec 20 is 8 PM on Saturday, Dec 19 in Central Time.
  startsAt: "2026-12-20T02:00:00Z",
  category: "Concert",
  venue: "Old Mill Music Hall",
  price: "$15",
  memberPrice: "$10",
};

// A locked event, as eventCardProps() gives it to a visitor: no venue, only where to find it.
const SOCIAL: EventCardProps = {
  title: "Members’ Holiday Social",
  href: "/events/holiday-social",
  startsAt: "2026-12-20T23:00:00Z",
  membersOnly: true,
  venue: "Location visible to members",
  price: "Free",
};

const JAM: EventCardProps = {
  title: "Friday Blues Jam",
  href: "/events/friday-blues-jam",
  startsAt: "2027-01-02T01:00:00Z",
  repeats: "weekly",
};

const HEADING = {
  eyebrow: "On the calendar",
  title: "Upcoming events",
  action: { label: "Full calendar", href: "/events" },
};

const LOOKS: [string, ComponentType<UpcomingEventsProps>][] = [
  ["A, tickets", UpcomingEventsTickets],
  ["B, show bill", UpcomingEventsShowBill],
  ["C, spotlight", UpcomingEventsSpotlight],
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(LOOKS)("section 2, option %s", (_, Look) => {
  it("is a region named by its heading, with the eyebrow and a link to the full calendar", () => {
    render(<Look {...HEADING} events={[CONCERT]} />);
    const section = screen.getByRole("region", { name: "Upcoming events" });

    expect(within(section).getByRole("heading", { level: 2 })).toHaveTextContent("Upcoming events");
    expect(within(section).getByText("On the calendar")).toBeInTheDocument();
    expect(within(section).getByRole("link", { name: /^Full calendar/ })).toHaveAttribute(
      "href",
      "/events",
    );
  });

  it("lists each event with its title linked as a level-3 heading, in the order given", () => {
    render(<Look {...HEADING} events={[CONCERT, SOCIAL, JAM]} />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");

    expect(items).toHaveLength(3);
    expect(
      items.map((item) => within(item).getByRole("heading", { level: 3 }).textContent),
    ).toEqual([CONCERT.title, SOCIAL.title, JAM.title]);
    expect(within(items[0]).getByRole("link", { name: CONCERT.title })).toHaveAttribute(
      "href",
      CONCERT.href,
    );
  });

  it("shows the date and time in the Society's time zone, the venue, tags and prices", () => {
    render(<Look {...HEADING} events={[CONCERT]} />);
    const event = screen.getByRole("article");

    const date = event.querySelector("time")!;
    expect(date).toHaveAttribute("dateTime", "2026-12-20T02:00:00.000Z");
    expect(date).toHaveTextContent(/Dec/);
    expect(date).toHaveTextContent(/19/);
    expect(event).toHaveTextContent(/Sat/);
    // jest-dom folds the no-break space before PM into a space.
    expect(event).toHaveTextContent(/8:00\sPM/);
    expect(within(event).getByText(/Old Mill Music Hall/)).toBeInTheDocument();
    expect(within(event).getByText("Concert")).toBeInTheDocument();
    expect(within(event).getByText("$15 · Members $10")).toBeInTheDocument();
  });

  it("marks a members-only event and shows only what it's given about where it is", () => {
    render(<Look {...HEADING} events={[SOCIAL]} />);
    const event = screen.getByRole("article");

    expect(within(event).getByText("Members only")).toBeInTheDocument();
    expect(within(event).getByText(/Location visible to members/)).toBeInTheDocument();
    expect(within(event).getByText("Free")).toBeInTheDocument();
  });

  it("tags a repeating event and leaves out what it isn't given", () => {
    render(<Look {...HEADING} events={[JAM]} />);
    const event = screen.getByRole("article");

    expect(within(event).getByText("Weekly")).toBeInTheDocument();
    expect(within(event).queryByText("Members only")).not.toBeInTheDocument();
    expect(event).not.toHaveTextContent(/undefined|\$|Members/);
  });

  it("shows two dates of the same repeating event, each once", () => {
    const error = vi.spyOn(console, "error");
    const nextWeek = { ...JAM, startsAt: "2027-01-09T01:00:00Z" };
    render(<Look {...HEADING} events={[JAM, nextWeek]} />);

    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
  });

  it("says why there are no events instead of an empty list", () => {
    render(
      <Look {...HEADING} events={[]} emptyText="Nothing on the calendar yet. Check back soon." />,
    );
    const section = screen.getByRole("region", { name: "Upcoming events" });

    expect(
      within(section).getByText("Nothing on the calendar yet. Check back soon."),
    ).toBeVisible();
    expect(within(section).queryByRole("list")).not.toBeInTheDocument();
    expect(within(section).getByRole("link", { name: /^Full calendar/ })).toBeInTheDocument();
  });
});
