import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DirectoryEntry, VenueDirectory as Directory } from "@/sanity/content/directory";
import { VenueDirectory } from "./venue-directory";

const listDirectory = vi.hoisted(() => vi.fn<() => Promise<Directory>>());
vi.mock("@/sanity/content/directory", () => ({ listDirectory }));

const OLD_MILL: DirectoryEntry = {
  id: "entry-old-mill",
  venue: "Old Mill Music Hall",
  slug: "old-mill-music-hall",
  address: "410 Mill Street, Riverbend",
  capacity: "350",
  pay: "Door split or guarantee",
  notes: "Sound tech provided",
  contact: { name: "Sam Ortega", email: "booking@example.com", phone: "(479) 555-0100" },
};
const BLUEBIRD: DirectoryEntry = {
  id: "entry-bluebird",
  venue: "The Bluebird Lounge",
  notes: "Acoustic and duos only",
  contact: { phone: "(479) 555-0177" },
};
const COURTHOUSE: DirectoryEntry = { id: "entry-courthouse", venue: "Courthouse Square Stage" };

async function directory(result: Directory, returnTo = "/venue-directory") {
  listDirectory.mockResolvedValueOnce(result);
  return render(await VenueDirectory({ heading: "Venues", returnTo }));
}

describe("VenueDirectory", () => {
  beforeEach(() => listDirectory.mockReset());

  it("shows Band, Business and Sponsor members every venue with its booking contact", async () => {
    await directory({ contacts: true, visitor: false, entries: [OLD_MILL, BLUEBIRD, COURTHOUSE] });

    expect(screen.getByRole("heading", { level: 2, name: "Venues" })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Venues" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Venue", "Address", "Booking contact", "Capacity", "Pays", "Notes"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      [
        "Old Mill Music Hall",
        "410 Mill Street, Riverbend",
        "Sam Ortega · booking@example.com · (479) 555-0100",
        "350",
        "Door split or guarantee",
        "Sound tech provided",
      ],
      ["The Bluebird Lounge", "", "(479) 555-0177", "", "", "Acoustic and duos only"],
      ["Courthouse Square Stage", "", "", "", "", ""],
    ]);
    expect(screen.queryByText(/Booking contacts are for/)).not.toBeInTheDocument();
  });

  it("links each venue's name to its page, if it has a web address (backlog V-3)", async () => {
    await directory({ contacts: false, visitor: true, entries: [OLD_MILL, BLUEBIRD] });
    const table = screen.getByRole("table", { name: "Venues" });
    const [oldMill, bluebird] = within(table).getAllByRole("rowheader");
    expect(within(oldMill).getByRole("link", { name: "Old Mill Music Hall" })).toHaveAttribute(
      "href",
      "/venues/old-mill-music-hall",
    );
    // Made before venues had web addresses: no page yet, so no link.
    expect(bluebird).toHaveTextContent("The Bluebird Lounge");
    expect(within(bluebird).queryByRole("link")).not.toBeInTheDocument();
    // The search still finds a linked row by its name, and keeps the link.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the directory" }), {
      target: { value: "old mill" },
    });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByRole("link", { name: "Old Mill Music Hall" })).toHaveAttribute(
      "href",
      "/venues/old-mill-music-hall",
    );
  });

  it("searches the rows, booking contacts included", async () => {
    await directory({ contacts: true, visitor: false, entries: [OLD_MILL, BLUEBIRD] });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the directory" }), {
      target: { value: "ortega" },
    });
    const table = screen.getByRole("table", { name: "Venues" });
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Old Mill Music Hall"]);
    expect(screen.getByRole("status")).toHaveTextContent("Showing 1 of 2");
  });

  it("shows members without contacts the venues without a contact column, and who sees contacts", async () => {
    const { container } = await directory({
      contacts: false,
      visitor: false,
      entries: [{ ...OLD_MILL, contact: undefined }],
    });

    const table = screen.getByRole("table", { name: "Venues" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Venue", "Address", "Capacity", "Pays", "Notes"]);
    expect(within(table).getByRole("rowheader")).toHaveTextContent("Old Mill Music Hall");
    expect(
      screen.getByText(/^Booking contacts are for Band, Business and Sponsor members\./),
    ).toHaveTextContent(
      /^Booking contacts are for Band, Business and Sponsor members\. Compare membership levels$/,
    );
    expect(screen.getByRole("link", { name: "Compare membership levels" })).toHaveAttribute(
      "href",
      "/join",
    );
    // Signed in already: no Sign in link.
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent("Sam Ortega");
  });

  it("never shows a contact column without contacts, even if an entry has one", async () => {
    // The loader leaves contacts out for Individual members; this is the component's own guard.
    const { container } = await directory({ contacts: false, visitor: false, entries: [OLD_MILL] });
    expect(screen.queryByRole("columnheader", { name: "Booking contact" })).toBeNull();
    expect(container).not.toHaveTextContent("Sam Ortega");
    expect(container).not.toHaveTextContent("booking@example.com");
  });

  it("shows a visitor every venue, and offers to sign in and come back for contacts", async () => {
    await directory(
      {
        contacts: false,
        visitor: true,
        entries: [{ ...OLD_MILL, contact: undefined }, COURTHOUSE],
      },
      "/about",
    );
    const table = screen.getByRole("table", { name: "Venues" });
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Old Mill Music Hall", "Courthouse Square Stage"]);
    expect(screen.queryByRole("columnheader", { name: "Booking contact" })).toBeNull();
    expect(screen.getByRole("searchbox", { name: "Search the directory" })).toBeInTheDocument();
    expect(
      screen.getByText(/^Booking contacts are for Band, Business and Sponsor members\./),
    ).toHaveTextContent(
      /^Booking contacts are for Band, Business and Sponsor members\. Sign in to see them\. Compare membership levels$/,
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fabout",
    );
    expect(screen.getByRole("link", { name: "Compare membership levels" })).toHaveAttribute(
      "href",
      "/join",
    );
    // No lock: the directory is open to everyone (decision 0024).
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
  });

  it("says so when the directory has no venues yet", async () => {
    await directory({ contacts: true, visitor: false, entries: [] });
    expect(screen.getByRole("heading", { level: 2, name: "Venues" })).toBeInTheDocument();
    expect(screen.getByText("No venues in the directory yet. Check back soon.")).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/Booking contacts are for/)).not.toBeInTheDocument();
  });

  it("keeps the note about contacts when there are no venues yet", async () => {
    await directory({ contacts: false, visitor: true, entries: [] }, "/venue-directory");
    expect(screen.getByText("No venues in the directory yet. Check back soon.")).toBeVisible();
    expect(screen.getByText(/^Booking contacts are for/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fvenue-directory",
    );
  });
});
