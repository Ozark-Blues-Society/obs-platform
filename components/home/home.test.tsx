import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PlaceholderPhoto } from "@/components/ui/placeholder-photo";
import { CardSection } from "./card-section";
import { HomeHero } from "./home-hero";
import { MembershipCta } from "./membership-cta";
import { SponsorBand } from "./sponsor-band";

const NEXT = {
  title: "Friday Blues Jam",
  href: "/events/friday-blues-jam",
  // 01:00 UTC on Dec 19 is 7 PM on Dec 18 in Central Time.
  startsAt: "2026-12-19T01:00:00Z",
  venue: "The Riverside Tap",
};

describe("HomeHero", () => {
  it("has the page's level-1 heading and its calls to action, in order", () => {
    render(
      <HomeHero
        heading="Live music, local players."
        eyebrow="A community nonprofit"
        intro="Concerts and jams."
        primaryAction={{ label: "Become a Member", href: "/join" }}
        otherActions={[
          { label: "See Upcoming Shows", href: "/events" },
          { label: "Donate", href: "/donate" },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Live music, local players.",
    );
    expect(
      screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["Become a Member", "/join"],
      ["See Upcoming Shows", "/events"],
      ["Donate", "/donate"],
    ]);
    expect(screen.queryByRole("region", { name: "Next up" })).not.toBeInTheDocument();
  });

  it("shows the next event in the Society's time zone, with a link naming the event", () => {
    render(
      <HomeHero
        heading="Live music"
        primaryAction={{ label: "Join", href: "/join" }}
        nextEvent={NEXT}
      />,
    );
    const nextUp = screen.getByRole("region", { name: "Next up" });

    expect(within(nextUp).getByRole("heading", { level: 3 })).toHaveTextContent("Friday Blues Jam");
    expect(within(nextUp).getByText("Dec")).toBeInTheDocument();
    expect(within(nextUp).getByText("18")).toBeInTheDocument();
    expect(within(nextUp).getByText(/The Riverside Tap · 7:00/)).toBeInTheDocument();
    expect(within(nextUp).getByRole("link", { name: "Details: Friday Blues Jam" })).toHaveAttribute(
      "href",
      "/events/friday-blues-jam",
    );
  });

  it("marks a members-only event", () => {
    render(
      <HomeHero
        heading="Live music"
        primaryAction={{ label: "Join", href: "/join" }}
        nextEvent={{ ...NEXT, membersOnly: true, venue: "Location visible to members" }}
      />,
    );
    const nextUp = screen.getByRole("region", { name: "Next up" });

    expect(within(nextUp).getByText("Members only")).toBeInTheDocument();
    expect(within(nextUp).getByText(/^Location visible to members · 7:00/)).toBeInTheDocument();
  });

  it("leaves the venue out when there is none to show", () => {
    render(
      <HomeHero
        heading="Live music"
        primaryAction={{ label: "Join", href: "/join" }}
        nextEvent={{ ...NEXT, venue: undefined }}
      />,
    );
    expect(screen.queryByText(/Riverside/)).not.toBeInTheDocument();
  });

  it("keeps the background photo away from screen readers", () => {
    const { container } = render(
      <HomeHero
        heading="Live music"
        primaryAction={{ label: "Join", href: "/join" }}
        photo={<PlaceholderPhoto />}
      />,
    );
    expect(container.querySelector("svg")?.closest("[aria-hidden='true']")).not.toBeNull();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("SponsorBand", () => {
  it("spotlights the featured sponsor above every sponsor's logo", () => {
    render(
      <SponsorBand
        featured={{
          name: "Riverbend Brewing Co.",
          href: "https://example.com/",
          blurb: "Hosts our open jam.",
        }}
        sponsors={[
          { id: "sp-riverbend", name: "Riverbend Brewing Co." },
          { id: "sp-old-mill", name: "Old Mill Music Hall" },
        ]}
      />,
    );
    const band = screen.getByRole("region", { name: "Our sponsors" });

    expect(within(band).getByText("Featured sponsor")).toBeInTheDocument();
    expect(
      within(band).getByRole("heading", { level: 3, name: "Sponsor spotlight" }),
    ).toBeVisible();
    expect(within(band).getByText("Hosts our open jam.")).toBeInTheDocument();
    expect(
      within(band).getByRole("link", { name: /Visit Riverbend Brewing Co\./ }),
    ).toHaveAttribute("href", "https://example.com/");
    expect(
      within(band)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Riverbend Brewing Co.", "Old Mill Music Hall"]);
    expect(within(band).getByRole("link", { name: /Become a sponsor/ })).toHaveAttribute(
      "href",
      "/sponsors",
    );
  });

  it("works without a featured sponsor", () => {
    render(<SponsorBand sponsors={[{ id: "sp-old-mill", name: "Old Mill Music Hall" }]} />);
    expect(screen.queryByText("Featured sponsor")).not.toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Old Mill Music Hall");
  });

  it("lists two sponsors with the same name without mixing them up", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <SponsorBand
        sponsors={[
          { id: "sp-mill-2025", name: "Old Mill Music Hall" },
          { id: "sp-mill-2026", name: "Old Mill Music Hall" },
        ]}
      />,
    );

    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    // React warns about two children with the same key.
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("CardSection", () => {
  it("lists the cards under the section's heading", () => {
    render(
      <CardSection title="Upcoming events" action={{ label: "Full calendar", href: "/events" }}>
        <li>One</li>
        <li>Two</li>
      </CardSection>,
    );
    const section = screen.getByRole("region", { name: "Upcoming events" });

    expect(within(section).getAllByRole("listitem")).toHaveLength(2);
  });

  it("says when there are no cards", () => {
    render(<CardSection title="Upcoming events" emptyText="Nothing on the calendar yet." />);
    const section = screen.getByRole("region", { name: "Upcoming events" });

    expect(within(section).getByText("Nothing on the calendar yet.")).toBeInTheDocument();
    expect(within(section).queryByRole("list")).not.toBeInTheDocument();
  });
});

describe("MembershipCta", () => {
  it("asks visitors to join", () => {
    render(
      <MembershipCta
        heading="Membership starts at $30 a year."
        text="Members-only events and more."
        action={{ label: "See membership benefits", href: "/join" }}
      />,
    );

    expect(
      screen.getByRole("region", { name: "Membership starts at $30 a year." }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See membership benefits" })).toHaveAttribute(
      "href",
      "/join",
    );
  });
});
