import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  VENUE_DIRECTOR_MESSAGES,
  type RemoveVenueDirectorState,
  type VenueDirector,
} from "@/lib/admin/venue-directors-state";
import { VenueDirectorList } from "./venue-director-list";

const GRACE = "00000000-0000-4000-8100-000000000027";
const KELLY = "00000000-0000-4000-8100-000000000030";

const DIRECTORS: VenueDirector[] = [
  {
    id: GRACE,
    name: "Grace Holloway",
    email: "grace.holloway@example.com",
    canDirect: true,
    venues: [
      { id: "venue-attic", name: "Attic Room", published: true },
      { id: "fixture-venue-riverside-tap", name: "The Riverside Tap", published: true },
    ],
  },
  {
    id: KELLY,
    name: "Kelly Ward",
    email: "kelly.ward@example.com",
    canDirect: false,
    venues: [
      { id: "venue-mill", name: "Old Mill Music Hall", published: false },
      { id: "venue-gone", name: null, published: false },
    ],
  },
];

function answering(state: RemoveVenueDirectorState) {
  return vi.fn(async (): Promise<RemoveVenueDirectorState> => state);
}

describe("VenueDirectorList", () => {
  it("lists each director's venues with a Remove button named for that person and venue", () => {
    render(<VenueDirectorList directors={DIRECTORS} action={vi.fn()} />);

    const grace = screen.getByRole("list", { name: "Venues Grace Holloway directs" });
    expect(
      within(grace)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Attic RoomRemove", "The Riverside TapRemove"]);
    expect(
      screen.getByRole("button", {
        name: "Remove Grace Holloway as director of The Riverside Tap",
      }),
    ).toHaveTextContent("Remove");
    expect(screen.getByText("grace.holloway@example.com")).toBeVisible();
    expect(within(grace).queryByText(VENUE_DIRECTOR_MESSAGES.unpublished)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says which links do nothing, and why, and still offers to remove them", () => {
    render(<VenueDirectorList directors={DIRECTORS} action={vi.fn()} />);

    const kelly = screen.getByRole("list", { name: "Venues Kelly Ward directs" });
    expect(
      within(kelly)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      `Old Mill Music HallRemove${VENUE_DIRECTOR_MESSAGES.unpublished}`,
      `${VENUE_DIRECTOR_MESSAGES.deletedVenue}Remove${VENUE_DIRECTOR_MESSAGES.unpublished}`,
    ]);
    expect(
      screen.getByRole("button", { name: "Remove Kelly Ward as director of Old Mill Music Hall" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Remove Kelly Ward as director of the deleted venue" }),
    ).toBeVisible();
    // Her membership doesn't let her act on any of them; Grace's does.
    expect(screen.getAllByText(VENUE_DIRECTOR_MESSAGES.cantDirect)).toHaveLength(1);
    expect(screen.getByText(VENUE_DIRECTOR_MESSAGES.cantDirect).closest("li")).toHaveTextContent(
      "Kelly Ward",
    );
  });

  it("says when no one directs a venue", () => {
    render(<VenueDirectorList directors={[]} action={vi.fn()} />);

    expect(screen.getByText(VENUE_DIRECTOR_MESSAGES.none)).toBeVisible();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("sends the link that was chosen and announces that it's gone", async () => {
    const action = answering({
      status: "removed",
      message: "Grace Holloway no longer directs The Riverside Tap.",
    });
    render(<VenueDirectorList directors={DIRECTORS} action={action} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove Grace Holloway as director of The Riverside Tap",
      }),
    );

    // The region is always on the page, so wait for its text, not for the region.
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Grace Holloway no longer directs The Riverside Tap.",
      ),
    );
    const sent = action.mock.calls[0] as unknown as [RemoveVenueDirectorState, FormData];
    expect(sent[1].get("remove")).toBe(`${GRACE}:fixture-venue-riverside-tap`);
  });

  it("keeps the outcome on screen when the last director has left the list", async () => {
    const action = answering({
      status: "removed",
      message: "Grace Holloway no longer directs Attic Room.",
    });
    const { rerender } = render(
      <VenueDirectorList directors={DIRECTORS.slice(0, 1)} action={action} />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Grace Holloway as director of Attic Room" }),
    );
    await screen.findByText("Grace Holloway no longer directs Attic Room.");
    rerender(<VenueDirectorList directors={[]} action={action} />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Grace Holloway no longer directs Attic Room.",
    );
    expect(screen.getByText(VENUE_DIRECTOR_MESSAGES.none)).toBeVisible();
  });

  it("explains a refusal, and reads out the same one again on the next press", async () => {
    const action = answering({ status: "error", message: VENUE_DIRECTOR_MESSAGES.notAdmin });
    render(<VenueDirectorList directors={DIRECTORS} action={action} />);
    const remove = screen.getByRole("button", {
      name: "Remove Grace Holloway as director of Attic Room",
    });

    fireEvent.click(remove);
    const first = await screen.findByRole("alert");
    expect(first).toHaveTextContent(VENUE_DIRECTOR_MESSAGES.notAdmin);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(remove);

    // A new alert, which screen readers read out. The same one, unchanged, is read out by nobody.
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(first));
    expect(screen.getByRole("alert")).toHaveTextContent(VENUE_DIRECTOR_MESSAGES.notAdmin);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("keeps the pressed button focused while removing, and ignores more presses", async () => {
    let answer: (state: RemoveVenueDirectorState) => void = () => {};
    const action = vi.fn<
      (state: RemoveVenueDirectorState, formData: FormData) => Promise<RemoveVenueDirectorState>
    >(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(<VenueDirectorList directors={DIRECTORS} action={action} />);
    const attic = screen.getByRole("button", {
      name: "Remove Grace Holloway as director of Attic Room",
    });
    const mill = screen.getByRole("button", {
      name: "Remove Kelly Ward as director of Old Mill Music Hall",
    });

    attic.focus();
    fireEvent.click(attic);
    // Announced as unavailable, but not disabled: browsers take focus away from a disabled button.
    await waitFor(() => expect(attic).toHaveAttribute("aria-disabled", "true"));
    expect(mill).toHaveAttribute("aria-disabled", "true");
    expect(attic).toBeEnabled();
    expect(attic).toHaveFocus();
    fireEvent.click(attic);
    fireEvent.click(mill);

    await act(async () =>
      answer({ status: "removed", message: "Grace Holloway no longer directs Attic Room." }),
    );
    expect(await screen.findByText("Grace Holloway no longer directs Attic Room.")).toBeVisible();
    expect(action).toHaveBeenCalledOnce();
    expect(attic).not.toHaveAttribute("aria-disabled");
    expect(attic).toHaveFocus();
  });
});
