import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VenueDetails } from "./venue-details";

const details = () => screen.getByRole("region", { name: "Venue details" });
const terms = () =>
  within(details())
    .queryAllByRole("term")
    .map((term) => term.textContent);

describe("VenueDetails", () => {
  it("says where the venue is, with a map link, and its public directory details", () => {
    render(
      <VenueDetails
        address="410 Mill Street, Riverbend"
        mapUrl="https://maps.example.com/old-mill"
        capacity="350"
        pay="Door split or guarantee"
        notes="Sound tech provided"
      />,
    );
    expect(terms()).toEqual(["Where", "Capacity", "How it pays", "Notes"]);
    expect(details()).toHaveTextContent("410 Mill Street, Riverbend");
    expect(within(details()).getByRole("link", { name: "Map and directions" })).toHaveAttribute(
      "href",
      "https://maps.example.com/old-mill",
    );
    expect(details()).toHaveTextContent("350");
    expect(details()).toHaveTextContent("Door split or guarantee");
    expect(details()).toHaveTextContent("Sound tech provided");
  });

  it("leaves out what the venue doesn't have, such as a directory entry", () => {
    const { unmount } = render(<VenueDetails address="22 Front Street" />);
    expect(terms()).toEqual(["Where"]);
    expect(within(details()).queryByRole("link")).not.toBeInTheDocument();
    unmount();
    render(<VenueDetails address={null} mapUrl={null} capacity="80" />);
    expect(terms()).toEqual(["Capacity"]);
  });

  it("links only to a web address for the map", () => {
    for (const mapUrl of ["javascript:alert(1)", "data:text/html,hi", "not a link", "/map"]) {
      const { unmount } = render(<VenueDetails address="22 Front Street" mapUrl={mapUrl} />);
      expect(within(details()).queryByRole("link"), mapUrl).not.toBeInTheDocument();
      unmount();
    }
    render(<VenueDetails mapUrl="http://maps.example.com/riverside" />);
    expect(terms()).toEqual(["Where"]);
    expect(within(details()).getByRole("link", { name: "Map and directions" })).toBeVisible();
  });
});
