import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DirectoryArtist } from "@/lib/artists/directory-state";
import { ArtistCard } from "./artist-card";

const ARTIST: DirectoryArtist = {
  id: "00000000-0000-4000-8300-000000000001",
  actName: "Night Owls",
  photo: "/artists/00000000-0000-4000-8300-000000000001/photo?v=9b1e7c58",
  contactEmail: "night.owls@example.com",
  contactPhone: "(479) 555-0171",
  website: "https://www.example.com/night-owls",
  socialLinks: ["https://social.example.org/night.owls", "https://video.example.org/night-owls"],
};

const links = () =>
  within(screen.getByRole("list", { name: `How to reach ${ARTIST.actName}` }))
    .queryAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
const photo = () => screen.queryByRole("img", { name: "Photo of Night Owls" });
/** The plain surface that stands in for a photo, which screen readers skip. */
const standIn = () =>
  screen.getByRole("article").querySelector("span.size-full[aria-hidden=true]:empty");

afterEach(() => vi.restoreAllMocks());

describe("ArtistCard", () => {
  it("shows the act's name and photo, and every way to reach it as a link", () => {
    render(<ArtistCard artist={ARTIST} />);
    expect(screen.getByRole("heading", { level: 2, name: "Night Owls" })).toBeInTheDocument();
    expect(photo()).toHaveAttribute("src", ARTIST.photo);
    expect(standIn()).toBeNull();
    expect(links()).toEqual([
      ["night.owls@example.com", "mailto:night.owls@example.com"],
      ["(479) 555-0171", "tel:4795550171"],
      ["example.com/night-owls", "https://www.example.com/night-owls"],
      ["social.example.org/night.owls", "https://social.example.org/night.owls"],
      ["video.example.org/night-owls", "https://video.example.org/night-owls"],
    ]);
  });

  it("shows only what the artist filled in", () => {
    render(
      <ArtistCard
        artist={{
          ...ARTIST,
          photo: null,
          contactEmail: null,
          contactPhone: null,
          socialLinks: [],
        }}
      />,
    );
    expect(photo()).toBeNull();
    expect(standIn()).not.toBeNull();
    expect(links()).toEqual([["example.com/night-owls", "https://www.example.com/night-owls"]]);
  });

  it("doesn't link a phone number that can't be dialed", () => {
    render(<ArtistCard artist={{ ...ARTIST, contactPhone: "ask Lou" }} />);
    expect(screen.getByText("ask Lou")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "ask Lou" })).toBeNull();
  });

  it("shows the plain surface when the photo doesn't load", () => {
    render(<ArtistCard artist={ARTIST} />);
    fireEvent.error(photo()!);
    expect(photo()).toBeNull();
    expect(standIn()).not.toBeNull();
  });

  it("shows it too when the photo had failed before the page's scripts ran", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    const width = vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(0);
    const { unmount } = render(<ArtistCard artist={ARTIST} />);
    expect(photo()).toBeNull();
    expect(standIn()).not.toBeNull();
    unmount();

    // One that had already loaded stays.
    width.mockReturnValue(900);
    render(<ArtistCard artist={ARTIST} />);
    expect(photo()).not.toBeNull();
  });
});
