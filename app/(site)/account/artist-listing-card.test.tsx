import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  ARTIST_LISTING_MESSAGES,
  type ArtistListingStanding,
  type MyArtistListing,
  type OptOutResult,
} from "@/lib/artists/artist-listing-state";
import { ArtistListingCard } from "./artist-listing-card";

const LISTING: MyArtistListing = {
  actName: "The Mavis Crane Band",
  photoPath: null,
  contactEmail: "booking@maviscrane.example",
  contactPhone: null,
  website: "https://www.maviscrane.example/",
  socialLinks: ["https://www.facebook.com/maviscrane", "https://instagram.com/maviscrane"],
  optedOut: false,
  hidden: false,
};

type SetOptOut = (input: { optedOut: boolean }) => Promise<OptOutResult>;

function setup(
  standing: ArtistListingStanding,
  {
    listing = LISTING,
    canEdit = true,
  }: { listing?: MyArtistListing | null; canEdit?: boolean } = {},
  setOptOut = vi.fn<SetOptOut>(async () => ({ status: "saved" })),
) {
  render(
    <ArtistListingCard
      listing={listing}
      standing={standing}
      canEdit={canEdit}
      setOptOut={setOptOut}
    />,
  );
  return setOptOut;
}

const card = () => screen.getByRole("region", { name: "Your artist listing" });
const details = () =>
  within(card())
    .queryAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
const buttons = () =>
  within(card())
    .queryAllByRole("button")
    .map((button) => button.textContent);
const links = () =>
  within(card())
    .queryAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);

describe("ArtistListingCard", () => {
  it("shows a public listing as people see it, with the ways to change it and opt out", () => {
    setup("public");
    expect(within(card()).getByText("In the directory")).toBeInTheDocument();
    expect(card()).toHaveTextContent("Anyone can see it, members or not");
    expect(details()).toEqual([
      ["Act name", "The Mavis Crane Band"],
      ["Email", "booking@maviscrane.example"],
      ["Website", "maviscrane.example"],
      ["Social links", "facebook.com/maviscraneinstagram.com/maviscrane"],
    ]);
    expect(links()).toEqual([
      ["Artist Directory", "/artists"],
      ["Edit your listing", "/account/artist-listing"],
    ]);
    expect(buttons()).toEqual(["Opt out of the directory"]);
  });

  it.each([
    ["no listing yet", null],
    ["a listing without its details", { ...LISTING, actName: null }],
  ])("asks an artist with %s to fill it in", (_what, listing) => {
    setup("empty", { listing });
    expect(within(card()).getByText("Not filled in")).toBeInTheDocument();
    expect(details()).toEqual([]);
    expect(links()).toEqual([["Fill in your listing", "/account/artist-listing"]]);
    expect(buttons()).toEqual([]);
  });

  it("offers the way back in once the artist has opted out", () => {
    setup("opted-out", { listing: { ...LISTING, optedOut: true } });
    expect(card()).toHaveTextContent("You've opted out of the Artist Directory");
    expect(buttons()).toEqual(["Opt back in"]);
  });

  it("points an artist whose listing is hidden to the Society", () => {
    setup("hidden", { listing: { ...LISTING, hidden: true } });
    expect(card()).toHaveTextContent("An administrator has hidden your listing");
    expect(links()[0]).toEqual(["contact the Society", "/contact"]);
  });

  it("tells a lapsed artist it comes back on renewal, and still lets them opt out", () => {
    setup("ended", { canEdit: false });
    expect(card()).toHaveTextContent("It comes back by itself when you renew as an Artist member");
    expect(links()).toEqual([["renew as an Artist member", "/join"]]);
    expect(buttons()).toEqual(["Opt out of the directory"]);
  });

  it("says why it isn't shown once the member is at another level", () => {
    setup("other-level", { canEdit: false });
    expect(card()).toHaveTextContent("your membership is now at another level");
    expect(links()).toEqual([]);
    expect(buttons()).toEqual(["Opt out of the directory"]);
  });
});

describe("the opt-out button", () => {
  const press = async (name: string) => {
    const button = screen.getByRole("button", { name });
    button.focus();
    await act(async () => {
      fireEvent.click(button);
    });
    return button;
  };

  it("opts out, says so, and keeps focus", async () => {
    const setOptOut = setup("public");
    const button = await press("Opt out of the directory");
    expect(setOptOut).toHaveBeenCalledExactlyOnceWith({ optedOut: true });
    expect(screen.getByRole("status")).toHaveTextContent(
      "You've opted out of the Artist Directory.",
    );
    expect(button).toHaveFocus();
  });

  it("opts back in", async () => {
    const setOptOut = setup("opted-out", { listing: { ...LISTING, optedOut: true } });
    await press("Opt back in");
    expect(setOptOut).toHaveBeenCalledExactlyOnceWith({ optedOut: false });
    expect(screen.getByRole("status")).toHaveTextContent("You've opted back in.");
  });

  it("says when it didn't work, again each time", async () => {
    const setOptOut = vi
      .fn<SetOptOut>()
      .mockResolvedValueOnce({ status: "error", message: ARTIST_LISTING_MESSAGES.unavailable })
      .mockRejectedValueOnce(new Error("offline"));
    setup("public", {}, setOptOut);
    await press("Opt out of the directory");
    const first = screen.getByRole("alert");
    expect(first).toHaveTextContent(ARTIST_LISTING_MESSAGES.unavailable);
    await press("Opt out of the directory");
    const second = screen.getByRole("alert");
    expect(second).toHaveTextContent(ARTIST_LISTING_MESSAGES.unavailable);
    // A new element, so screen readers read the same words out again.
    expect(second).not.toBe(first);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
