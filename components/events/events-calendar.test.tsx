import { fireEvent, render, screen, within } from "@testing-library/react";
import { Activity } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EventOccurrence } from "@/lib/events/load";
import { EventsCalendarView } from "./events-calendar";

function date(
  id: string,
  startsAt: string,
  fields: Partial<EventOccurrence> = {},
): EventOccurrence {
  return {
    key: `${id}@${startsAt}`,
    eventId: id,
    href: `/events/${id}`,
    slug: id,
    title: `Event ${id}`,
    startsAt,
    category: "concert",
    categoryTitle: "Concert",
    repeats: null,
    membersOnly: false,
    locked: false,
    venue: "Old Mill Music Hall",
    address: "410 Mill Street, Riverbend",
    priceText: "$15",
    memberPrice: null,
    postedBy: "society",
    ...fields,
  };
}

// December 2026, in Central Time: the revue on Thursday the 10th, the jam, which a member posted, on
// Tuesdays the 1st and 8th, the members' social on Saturday the 12th.
const REVUE = date("revue", "2026-12-11T01:30:00.000Z");
const JAM = {
  category: "jam",
  categoryTitle: "Jam",
  repeats: "weekly" as const,
  venue: "The Tap",
  address: "8 Main Street, Eureka Springs",
  postedBy: "member" as const,
};
const JAM_1 = date("jam", "2026-12-02T01:00:00.000Z", JAM);
const JAM_8 = date("jam", "2026-12-09T01:00:00.000Z", JAM);
const SOCIAL = date("social", "2026-12-13T01:00:00.000Z", {
  category: "society",
  categoryTitle: "Society",
  membersOnly: true,
  locked: true,
  venue: null,
  address: null,
});
const FEED = {
  https: "https://ozarkblues.example/events/feed.ics",
  webcal: "webcal://ozarkblues.example/events/feed.ics",
};

/**
 * Renders the calendar at `address`. `follow()` gives it the address again after something changed
 * it, as Next.js does through useSearchParams: after a pill's change, or Back and Forward. Next.js
 * can be behind the address bar while someone types: `follow(search)` gives it an earlier one.
 */
function renderCalendar(
  address = "/events?month=2026-12",
  upcoming: readonly EventOccurrence[] = [JAM_8, REVUE, SOCIAL],
) {
  window.history.replaceState(null, "", address);
  const view = render(calendar(upcoming));
  return { follow: (search?: string) => view.rerender(calendar(upcoming, search)) };
}

const calendar = (upcoming: readonly EventOccurrence[], search = window.location.search) => (
  <EventsCalendarView
    month="2026-12"
    today="2026-12-08"
    dates={[JAM_1, JAM_8, REVUE, SOCIAL]}
    upcoming={upcoming}
    feed={FEED}
    search={new URLSearchParams(search)}
  />
);

const table = () => screen.getByRole("table", { name: "December 2026" });
/** The grid cell for a day of the month. */
const cellOf = (day: string) =>
  within(table())
    .getAllByRole("cell")
    .find((cell) => cell.querySelector("span")?.textContent === day)!;
const comingUp = () => screen.getByRole("complementary", { name: "Coming up" });
const searchBox = () => screen.getByRole("searchbox", { name: /^Search events/ });
const type = (text: string) => fireEvent.change(searchBox(), { target: { value: text } });

beforeEach(() => {
  window.history.replaceState(null, "", "/events?month=2026-12");
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("EventsCalendar", () => {
  it("draws the month with each date on its day, and today marked", () => {
    renderCalendar();
    expect(screen.getByRole("heading", { level: 2, name: "December 2026" })).toBeInTheDocument();
    const jam = { name: "Event jam, posted by a member" };
    expect(within(cellOf("1")).getByRole("link", jam)).toHaveAttribute("href", "/events/jam");
    expect(within(cellOf("8")).getByRole("link", jam)).toBeInTheDocument();
    expect(
      within(cellOf("10")).getByRole("link", { name: "Event revue, posted by the Blues Society" }),
    ).toBeInTheDocument();
    expect(
      within(cellOf("12")).getByRole("link", {
        name: "Event social, members only, posted by the Blues Society",
      }),
    ).toBeInTheDocument();
    expect(cellOf("8")).toHaveAttribute("aria-current", "date");
    expect(cellOf("9")).not.toHaveAttribute("aria-current");
    // December 1, 2026 is a Tuesday: two blank days before it.
    expect(
      within(table())
        .getAllByRole("cell")
        .slice(0, 3)
        .map((cell) => cell.textContent),
    ).toEqual(["", "", "1Event jam"]);
  });

  it("links to the months before and after, keeping the view and category", () => {
    renderCalendar("/events?month=2026-12&view=list&category=jam");
    expect(screen.getByRole("link", { name: "Previous month, November 2026" })).toHaveAttribute(
      "href",
      "/events?month=2026-11&view=list&category=jam",
    );
    expect(screen.getByRole("link", { name: "Next month, January 2027" })).toHaveAttribute(
      "href",
      "/events?month=2027-01&view=list&category=jam",
    );
  });

  it("filters the grid and Coming up by category, and puts it in the address", () => {
    const { follow } = renderCalendar();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("4 dates in December 2026");
    fireEvent.click(screen.getByRole("button", { name: "Jam" }));
    expect(window.location.search).toBe("?month=2026-12&category=jam");
    follow();

    expect(screen.getByRole("button", { name: "Jam" })).toHaveAttribute("aria-pressed", "true");
    expect(
      within(table())
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Event jam", "Event jam"]);
    expect(within(comingUp()).getAllByRole("article")).toHaveLength(1);
    expect(status).toHaveTextContent("2 dates (Jam) in December 2026");
    expect(window.location.search).toBe("?month=2026-12&category=jam");
    expect(screen.getByRole("link", { name: "Next month, January 2027" })).toHaveAttribute(
      "href",
      "/events?month=2027-01&category=jam",
    );

    fireEvent.click(screen.getByRole("button", { name: "Workshop" }));
    follow();
    expect(
      screen.getByText("Nothing on the calendar in December 2026 under Workshop."),
    ).toBeVisible();
    expect(within(comingUp()).getByText("Nothing coming up yet. Check back soon.")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(window.location.search).toBe("?month=2026-12");
  });

  it("marks who posted each event, with a shape of its own that the key explains", () => {
    renderCalendar();
    const shape = (element: HTMLElement) => element.querySelector("path")!.getAttribute("d");
    const [society, member] = within(screen.getByRole("list", { name: "Key" })).getAllByRole(
      "listitem",
    );
    expect(society).toHaveTextContent("Posted by the Blues Society");
    expect(member).toHaveTextContent("Posted by a member");
    expect(shape(society)).not.toBe(shape(member));

    const [jam, revue] = within(comingUp()).getAllByRole("article");
    expect(jam).toHaveTextContent("Posted by a member");
    expect(revue).toHaveTextContent("Posted by the Blues Society");
    for (const element of [jam, cellOf("8")]) expect(shape(element)).toBe(shape(member));
    for (const element of [revue, cellOf("10")]) expect(shape(element)).toBe(shape(society));
  });

  it("shows the photo of the act that sent a gig on its cards, not in the grid", () => {
    const artistPhoto = { src: "/artists/1/photo?v=1", alt: "Photo of Night Owls" };
    const upcoming = [{ ...JAM_8, artistPhoto }, REVUE];
    renderCalendar("/events?month=2026-12", upcoming);
    const [jam, revue] = within(comingUp()).getAllByRole("article");
    expect(within(jam).getByRole("img", { name: "Photo of Night Owls" })).toHaveAttribute(
      "src",
      "/artists/1/photo?v=1",
    );
    expect(within(revue).queryByRole("img")).not.toBeInTheDocument();
    expect(within(table()).queryByRole("img")).not.toBeInTheDocument();
  });

  it("searches the grid and Coming up by name, venue and town as someone types", () => {
    const { follow } = renderCalendar();
    const names = (place: HTMLElement) =>
      within(place)
        .getAllByRole("link")
        .map((link) => link.textContent);
    type("Eureka  springs ");
    expect(window.location.search).toBe("?month=2026-12&q=Eureka+springs");
    follow();
    expect(names(table())).toEqual(["Event jam", "Event jam"]);
    expect(within(comingUp()).getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      "2 dates in December 2026 and 1 event coming up match “Eureka springs”",
    );
    // The box keeps what was typed, spaces and all, and the month links keep the search.
    expect(searchBox()).toHaveValue("Eureka  springs ");
    expect(screen.getByRole("link", { name: "Next month, January 2027" })).toHaveAttribute(
      "href",
      "/events?month=2027-01&q=Eureka+springs",
    );

    type("old mill");
    follow();
    expect(names(table())).toEqual(["Event revue"]);

    // With a category too, an event has to match both.
    fireEvent.click(screen.getByRole("button", { name: "Jam" }));
    follow();
    expect(
      screen.getByText("Nothing on the calendar in December 2026 under Jam matches “old mill”."),
    ).toBeVisible();
    expect(within(comingUp()).getByText("Nothing coming up matches “old mill”.")).toBeVisible();

    type("");
    expect(window.location.search).toBe("?month=2026-12&category=jam");
  });

  it("lists every event a search finds in Coming up, five without one", () => {
    const upcoming = Array.from({ length: 7 }, (_, index) =>
      date(`gig-${index}`, `2027-01-0${index + 1}T01:00:00.000Z`),
    );
    const { follow } = renderCalendar(undefined, upcoming);
    expect(within(comingUp()).getAllByRole("article")).toHaveLength(5);
    type("gig");
    follow();
    expect(within(comingUp()).getAllByRole("article")).toHaveLength(7);
  });

  it("follows the address in the search box after Back, but not while someone types", () => {
    const { follow } = renderCalendar("/events?month=2026-12&q=jam");
    expect(searchBox()).toHaveValue("jam");
    window.history.replaceState(null, "", "/events?month=2026-12&q=revue");
    follow();
    expect(searchBox()).toHaveValue("revue");

    // The calendar catches up with "so" once the box and the address already say "social".
    type("so");
    const behind = window.location.search;
    type("social");
    follow(behind);
    expect(searchBox()).toHaveValue("social");
    follow();
    expect(searchBox()).toHaveValue("social");
  });

  it("searches for what someone typed before the page was ready", () => {
    // The page as the server sent it, typed in before React takes it over.
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(calendar([JAM_8]));
    container.querySelector("input")!.value = "revue";
    render(calendar([JAM_8]), { container, hydrate: true });
    expect(window.location.search).toBe("?month=2026-12&q=revue");
    expect(searchBox()).toHaveValue("revue");
  });

  it("shows what a link says to someone coming back, not the search they left", () => {
    // Next.js keeps a page someone leaves in a hidden <Activity>, and shows it again on their return.
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>{calendar([JAM_8, REVUE])}</Activity>
    );
    const { rerender } = render(page("visible"));
    type("jam");
    rerender(page("hidden"));
    window.history.replaceState(null, "", "/events?month=2026-12&q=revue");
    rerender(page("visible"));
    expect(window.location.search).toBe("?month=2026-12&q=revue");
    expect(searchBox()).toHaveValue("revue");

    rerender(page("hidden"));
    window.history.replaceState(null, "", "/events?month=2026-12");
    rerender(page("visible"));
    expect(window.location.search).toBe("?month=2026-12");
    expect(searchBox()).toHaveValue("");
  });

  it("shows what the address says when it changes, as after Back", () => {
    const { follow } = renderCalendar("/events?month=2026-12&category=jam");
    expect(screen.getByRole("button", { name: "Jam" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("2 dates (Jam) in December 2026");

    // Back to an entry whose address has the list and every category.
    window.history.replaceState(null, "", "/events?month=2026-12&view=list");
    follow();
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("4 dates in December 2026");
  });

  it("shows the month as a list of event cards", () => {
    const { follow } = renderCalendar();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(window.location.search).toBe("?month=2026-12&view=list");
    follow();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const month = screen.getByRole("region", { name: "December 2026" });
    expect(
      within(month)
        .getAllByRole("article")
        .map((card) => within(card).getByRole("heading").textContent),
    ).toEqual(["Event jam", "Event jam", "Event revue", "Event social"]);
    // A locked event's card says its place is for members.
    expect(within(month).getAllByRole("article")[3]).toHaveTextContent(
      "Location visible to members",
    );
  });

  it("offers the calendar feed", () => {
    renderCalendar();
    expect(within(comingUp()).getByRole("link", { name: "Apple Calendar" })).toHaveAttribute(
      "href",
      FEED.webcal,
    );
    expect(within(comingUp()).getByRole("link", { name: FEED.https })).toHaveAttribute(
      "href",
      FEED.https,
    );
  });
});
