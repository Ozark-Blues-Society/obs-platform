import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VenueCard } from "./venue-card";

const RIVERSIDE = { id: "venue-riverside", name: "The Riverside Tap", slug: "riverside-tap" };

describe("VenueCard", () => {
  it("names the venue, linked to its page, with the way in to add an event there", () => {
    render(<VenueCard venue={RIVERSIDE} />);
    const card = screen.getByRole("region", { name: "The Riverside Tap" });
    expect(card).toHaveTextContent("Your venue");
    expect(
      within(within(card).getByRole("heading", { level: 2 })).getByRole("link", {
        name: "The Riverside Tap",
      }),
    ).toHaveAttribute("href", "/venues/riverside-tap");
    // Its name says which venue, for a member who directs more than one.
    expect(
      within(card).getByRole("link", { name: "Add an event at The Riverside Tap" }),
    ).toHaveAttribute("href", "/account/venues/venue-riverside/events/new");
  });

  it("shows the name alone while the venue has no web address, and still takes events", () => {
    render(<VenueCard venue={{ ...RIVERSIDE, slug: null }} />);
    const card = screen.getByRole("region", { name: "The Riverside Tap" });
    expect(within(card).getAllByRole("link")).toHaveLength(1);
    expect(within(card).getByRole("link", { name: /Add an event/ })).toBeInTheDocument();
  });
});
