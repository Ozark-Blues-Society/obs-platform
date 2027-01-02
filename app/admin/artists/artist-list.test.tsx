import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AdminArtistListing, HideListingState } from "@/lib/admin/artist-listings-state";
import { ArtistList } from "./artist-list";

const OWLS = "00000000-0000-4000-8300-000000000001";
const WALSH = "00000000-0000-4000-8300-000000000005";
const TASHA = "00000000-0000-4000-8100-000000000018";

const listing = (changes: Partial<AdminArtistListing>): AdminArtistListing => ({
  id: OWLS,
  actName: "Night Owls",
  photo: null,
  contactEmail: "night.owls@example.com",
  contactPhone: null,
  website: null,
  socialLinks: [],
  standing: "public",
  member: { id: TASHA, name: "Tasha Moore" },
  ...changes,
});
const LISTINGS = [
  listing({ id: WALSH, actName: "Backroad Walsh", standing: "hidden" }),
  listing({ photo: `/artists/${OWLS}/photo?v=9b1e7c58` }),
];

const answering = (state: HideListingState) => vi.fn(async (): Promise<HideListingState> => state);
const item = (actName: string) =>
  screen.getByRole("heading", { name: actName }).closest<HTMLElement>("li")!;

describe("ArtistList", () => {
  it("shows what's in each listing, whose it is, where it stands and what can be done", () => {
    render(<ArtistList listings={LISTINGS} action={vi.fn()} />);

    const owls = within(item("Night Owls"));
    expect(owls.getByText("In the directory")).toBeVisible();
    expect(owls.getByRole("link", { name: "Tasha Moore" })).toHaveAttribute(
      "href",
      `/admin/members/${TASHA}`,
    );
    expect(owls.getByRole("link", { name: "night.owls@example.com" })).toBeVisible();
    expect(owls.getByRole("img", { name: "Photo of Night Owls" })).toHaveAttribute(
      "src",
      `/artists/${OWLS}/photo?v=9b1e7c58`,
    );
    expect(owls.getByRole("button", { name: "Hide Night Owls" })).toHaveTextContent("Hide");

    const walsh = within(item("Backroad Walsh"));
    expect(walsh.getByText("Hidden")).toBeVisible();
    // Someone who speaks the button's words has to find them in its name.
    expect(walsh.getByRole("button", { name: "Show again: Backroad Walsh" })).toHaveTextContent(
      "Show again",
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it.each([
    ["Hide Night Owls", `hide:${OWLS}`],
    ["Show again: Backroad Walsh", `show:${WALSH}`],
  ])("“%s” sends %s, and what happened is announced", async (name, value) => {
    const action = answering({ status: "done", message: "It's done." });
    render(<ArtistList listings={LISTINGS} action={action} />);
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("It's done."));
    const sent = action.mock.calls[0] as unknown as [HideListingState, FormData];
    expect(sent[1].get("change")).toBe(value);
  });

  it("explains a refusal", async () => {
    render(
      <ArtistList
        listings={LISTINGS}
        action={answering({ status: "error", message: "It didn't work." })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hide Night Owls" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("It didn't work.");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("keeps the pressed button focused as it turns into the other one, and sends once", async () => {
    let answer: (state: HideListingState) => void = () => {};
    const action = vi.fn(() => new Promise<HideListingState>((resolve) => (answer = resolve)));
    const { rerender } = render(<ArtistList listings={LISTINGS} action={action} />);
    const button = screen.getByRole("button", { name: "Hide Night Owls" });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(button);

    // The page shows the list afresh with the answer.
    await act(async () => answer({ status: "done", message: "It's done." }));
    rerender(
      <ArtistList listings={[LISTINGS[0], listing({ standing: "hidden" })]} action={action} />,
    );
    expect(action).toHaveBeenCalledOnce();
    expect(button).toHaveAccessibleName("Show again: Night Owls");
    expect(button).toHaveFocus();
  });

  it("says when there are none", () => {
    render(<ArtistList listings={[]} action={vi.fn()} />);
    expect(screen.getByText("No artist has filled in a listing yet.")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
