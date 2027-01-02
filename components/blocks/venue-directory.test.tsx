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
  phone: "(479) 555-0100",
  contactName: "Sam Ortega",
  notes: "House PA · All ages · Sound tech provided",
};
const BLUEBIRD: DirectoryEntry = {
  id: "entry-bluebird",
  venue: "The Bluebird Lounge",
  phone: "(479) 555-0177",
  notes: "Smoking venue",
};
const COURTHOUSE: DirectoryEntry = { id: "entry-courthouse", venue: "Courthouse Square Stage" };

const MEMBER = { allowed: true } as const;

async function directory(result: Directory, returnTo = "/venue-directory") {
  listDirectory.mockResolvedValueOnce(result);
  return render(await VenueDirectory({ heading: "Venues", returnTo }));
}

/** The venues in the table, top to bottom. */
const venues = () =>
  within(screen.getByRole("table", { name: "Venues" }))
    .getAllByRole("rowheader")
    .map((cell) => cell.textContent);

describe("VenueDirectory", () => {
  beforeEach(() => listDirectory.mockReset());

  it("shows active members every venue with the board's columns", async () => {
    await directory({ access: MEMBER, entries: [OLD_MILL, BLUEBIRD, COURTHOUSE] });

    expect(screen.getByRole("heading", { level: 2, name: "Venues" })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Venues" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Venue", "Address", "Phone", "Contact name", "Notes"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      [
        "Old Mill Music Hall",
        "410 Mill Street, Riverbend",
        "(479) 555-0100",
        "Sam Ortega",
        "House PA · All ages · Sound tech provided",
      ],
      ["The Bluebird Lounge", "", "(479) 555-0177", "", "Smoking venue"],
      ["Courthouse Square Stage", "", "", "", ""],
    ]);
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
  });

  it("links each venue's name to its page, if it has a web address (backlog V-3)", async () => {
    await directory({ access: MEMBER, entries: [OLD_MILL, BLUEBIRD] });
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
    expect(venues()).toEqual(["Old Mill Music Hall"]);
    expect(within(table).getByRole("link", { name: "Old Mill Music Hall" })).toHaveAttribute(
      "href",
      "/venues/old-mill-music-hall",
    );
  });

  it("searches every column, contact names and notes included", async () => {
    await directory({ access: MEMBER, entries: [OLD_MILL, BLUEBIRD] });
    const search = screen.getByRole("searchbox", { name: "Search the directory" });
    fireEvent.change(search, { target: { value: "ortega" } });
    expect(venues()).toEqual(["Old Mill Music Hall"]);
    expect(screen.getByRole("status")).toHaveTextContent("Showing 1 of 2");
    fireEvent.change(search, { target: { value: "smoking" } });
    expect(venues()).toEqual(["The Bluebird Lounge"]);
  });

  it("shows a visitor a lock with ways to sign in and to join: no search, no list", async () => {
    await directory({ access: { allowed: false, reason: "sign-in" }, entries: [] }, "/about");

    expect(screen.getByRole("heading", { level: 2, name: "Venues" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "This directory is for members" }),
    ).toBeVisible();
    expect(screen.getByText("Sign in or join to see it.")).toBeVisible();
    // Signing in brings the visitor back to this page.
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fabout",
    );
    expect(screen.getByRole("link", { name: "Join now" })).toHaveAttribute("href", "/join");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("asks someone signed in to join, or to renew a membership that has ended", async () => {
    const { unmount } = await directory({
      access: { allowed: false, reason: "join" },
      entries: [],
    });
    expect(screen.getByText("Join the Society to see it.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Join now" })).toHaveAttribute("href", "/join");
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    unmount();

    await directory({ access: { allowed: false, reason: "renew" }, entries: [] });
    expect(
      screen.getByRole("heading", { level: 3, name: "Your membership has ended" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Renew" })).toHaveAttribute("href", "/join");
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("shows no row without an active membership, even if it were given one", async () => {
    // The loader gives none; this is the component's own guard.
    for (const reason of ["sign-in", "join", "renew"] as const) {
      const { container, unmount } = await directory({
        access: { allowed: false, reason },
        entries: [OLD_MILL],
      });
      for (const text of [OLD_MILL.venue, OLD_MILL.address, OLD_MILL.phone, OLD_MILL.contactName]) {
        expect(container, reason).not.toHaveTextContent(text!);
      }
      unmount();
    }
  });

  it("tells active members when the directory has no venues yet", async () => {
    await directory({ access: MEMBER, entries: [] });
    expect(screen.getByRole("heading", { level: 2, name: "Venues" })).toBeInTheDocument();
    expect(screen.getByText("No venues in the directory yet. Check back soon.")).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
});
