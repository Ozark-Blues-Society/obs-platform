import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  VENUE_DIRECTOR_MESSAGES,
  type AddVenueDirectorState,
} from "@/lib/admin/venue-directors-state";
import { VenueDirectorForm } from "./venue-director-form";

const VENUES = [
  { id: "venue-attic", name: "Attic Room" },
  { id: "fixture-venue-riverside-tap", name: "The Riverside Tap" },
];

function answering(state: AddVenueDirectorState) {
  return vi.fn(async (): Promise<AddVenueDirectorState> => state);
}

function submit(email: string, venue: string) {
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Venue"), { target: { value: venue } });
  fireEvent.click(screen.getByRole("button", { name: "Add director" }));
}

describe("VenueDirectorForm", () => {
  it("labels both fields and offers the published venues it's given", () => {
    render(<VenueDirectorForm venues={VENUES} action={vi.fn()} />);

    const email = screen.getByLabelText("Email address");
    expect(email).toHaveAttribute("type", "email");
    expect(email).toHaveAccessibleDescription(VENUE_DIRECTOR_MESSAGES.emailHint);
    const venue = screen.getByLabelText("Venue");
    expect(venue).toHaveAccessibleDescription(VENUE_DIRECTOR_MESSAGES.venueHint);
    expect(
      screen
        .getAllByRole("option")
        .map((option) => [option.textContent, option.getAttribute("value")]),
    ).toEqual([
      ["Choose a venue", ""],
      ["Attic Room", "venue-attic"],
      ["The Riverside Tap", "fixture-venue-riverside-tap"],
    ]);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("sends the address and venue, and shows a problem with the address on that field", async () => {
    const action = answering({
      status: "error",
      field: "email",
      message: VENUE_DIRECTOR_MESSAGES.noAccount,
      email: "kelly@example.com",
      venue: "fixture-venue-riverside-tap",
    });
    render(<VenueDirectorForm venues={VENUES} action={action} />);

    submit("kelly@example.com", "fixture-venue-riverside-tap");

    expect(await screen.findByRole("alert")).toHaveTextContent(VENUE_DIRECTOR_MESSAGES.noAccount);
    const sent = action.mock.calls[0] as unknown as [AddVenueDirectorState, FormData];
    expect(Object.fromEntries(sent[1])).toEqual({
      email: "kelly@example.com",
      venue: "fixture-venue-riverside-tap",
    });
    const email = screen.getByLabelText("Email address");
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription(
      `${VENUE_DIRECTOR_MESSAGES.emailHint} ${VENUE_DIRECTOR_MESSAGES.noAccount}`,
    );
    // What was sent stays, so it can be corrected.
    expect(email).toHaveValue("kelly@example.com");
    expect(screen.getByLabelText("Venue")).toHaveValue("fixture-venue-riverside-tap");
  });

  it("shows a missing venue on the venue field", async () => {
    render(
      <VenueDirectorForm
        venues={VENUES}
        action={answering({
          status: "error",
          field: "venue",
          message: VENUE_DIRECTOR_MESSAGES.venueMissing,
          email: "grace.holloway@example.com",
          venue: "",
        })}
      />,
    );

    submit("grace.holloway@example.com", "");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      VENUE_DIRECTOR_MESSAGES.venueMissing,
    );
    expect(screen.getByLabelText("Venue")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Venue")).toHaveAccessibleDescription(
      `${VENUE_DIRECTOR_MESSAGES.venueHint} ${VENUE_DIRECTOR_MESSAGES.venueMissing}`,
    );
    expect(screen.getByLabelText("Email address")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Email address")).toHaveValue("grace.holloway@example.com");
  });

  it("goes back to choosing when the venue sent is no longer on the list", async () => {
    render(
      <VenueDirectorForm
        venues={VENUES}
        action={answering({
          status: "error",
          field: "venue",
          message: VENUE_DIRECTOR_MESSAGES.venueGone,
          email: "grace.holloway@example.com",
          venue: "venue-mill",
        })}
      />,
    );

    submit("grace.holloway@example.com", "venue-attic");

    expect(await screen.findByRole("alert")).toHaveTextContent(VENUE_DIRECTOR_MESSAGES.venueGone);
    expect(screen.getByLabelText("Venue")).toHaveValue("");
  });

  it("shows a problem that isn't about one field without marking either", async () => {
    render(
      <VenueDirectorForm
        venues={VENUES}
        action={answering({
          status: "error",
          field: null,
          message: "Grace Holloway already directs The Riverside Tap.",
          email: "grace.holloway@example.com",
          venue: "fixture-venue-riverside-tap",
        })}
      />,
    );

    submit("grace.holloway@example.com", "fixture-venue-riverside-tap");

    expect(await screen.findByRole("alert")).toHaveTextContent("already directs The Riverside Tap");
    expect(screen.getByLabelText("Email address")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Venue")).not.toHaveAttribute("aria-invalid");
  });

  it("announces the new director and clears the form", async () => {
    render(
      <VenueDirectorForm
        venues={VENUES}
        action={answering({
          status: "added",
          message: "Grace Holloway now directs The Riverside Tap.",
        })}
      />,
    );

    submit("grace.holloway@example.com", "fixture-venue-riverside-tap");

    // The region is always on the page, so wait for its text, not for the region.
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Grace Holloway now directs The Riverside Tap.",
      ),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Email address")).toHaveValue(""));
    expect(screen.getByLabelText("Venue")).toHaveValue("");
  });

  it("reads out a repeated problem again", async () => {
    const action = answering({
      status: "error",
      field: "email",
      message: VENUE_DIRECTOR_MESSAGES.noAccount,
      email: "kelly@example.com",
      venue: "venue-attic",
    });
    render(<VenueDirectorForm venues={VENUES} action={action} />);

    submit("kelly@example.com", "venue-attic");
    const first = await screen.findByRole("alert");
    submit("kelly@example.com", "venue-attic");

    // A new alert, which screen readers read out. The same one, unchanged, is read out by nobody.
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(first));
    expect(screen.getByRole("alert")).toHaveTextContent(VENUE_DIRECTOR_MESSAGES.noAccount);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("keeps the button focused while adding, and ignores another press", async () => {
    let answer: (state: AddVenueDirectorState) => void = () => {};
    const action = vi.fn<
      (state: AddVenueDirectorState, formData: FormData) => Promise<AddVenueDirectorState>
    >(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(<VenueDirectorForm venues={VENUES} action={action} />);
    const button = screen.getByRole("button", { name: "Add director" });

    button.focus();
    submit("grace.holloway@example.com", "venue-attic");
    expect(await screen.findByRole("button", { name: "Adding the director…" })).toBe(button);
    // Announced as unavailable, but not disabled: browsers take focus away from a disabled button.
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    fireEvent.click(button);

    await act(async () =>
      answer({ status: "added", message: "Grace Holloway now directs Attic Room." }),
    );
    expect(await screen.findByText("Grace Holloway now directs Attic Room.")).toBeInTheDocument();
    expect(action).toHaveBeenCalledOnce();
    expect(button).toHaveFocus();
  });
});
