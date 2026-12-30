import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VenueDetails } from "./venue-details";

const details = () => screen.getByRole("region", { name: "Venue details" });
const terms = () =>
  within(details())
    .queryAllByRole("term")
    .map((term) => term.textContent);

describe("VenueDetails", () => {
  it("says where the venue is, with a map link, and the directory's notes if it's given them", () => {
    render(
      <VenueDetails
        address="410 Mill Street, Riverbend"
        mapUrl="https://maps.example.com/old-mill"
        notes="House PA · Sound tech provided"
      />,
    );
    expect(terms()).toEqual(["Where", "Notes"]);
    expect(details()).toHaveTextContent("410 Mill Street, Riverbend");
    expect(within(details()).getByRole("link", { name: "Map and directions" })).toHaveAttribute(
      "href",
      "https://maps.example.com/old-mill",
    );
    expect(details()).toHaveTextContent("House PA · Sound tech provided");
  });

  it("leaves out what it isn't given, such as the notes for a visitor", () => {
    const { unmount } = render(<VenueDetails address="22 Front Street" notes={null} />);
    expect(terms()).toEqual(["Where"]);
    expect(within(details()).queryByRole("link")).not.toBeInTheDocument();
    unmount();
    render(<VenueDetails address={null} mapUrl={null} notes="Outdoor" />);
    expect(terms()).toEqual(["Notes"]);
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
