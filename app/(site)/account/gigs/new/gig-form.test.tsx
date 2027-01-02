import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GIG_MESSAGES, type SubmitGigResult } from "@/lib/gigs/gig-state";
import { readOnFocus } from "@/lib/testing/read-on-focus";
import { GigForm } from "./gig-form";

const VENUES = [
  { id: "venue-blue-room", name: "Blue Room" },
  { id: "venue-old-mill", name: "Old Mill Music Hall" },
];

/** A date a week from now, on the Society's calendar, as a date input gives it. */
const NEXT_WEEK = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
  new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
);

type Submit = (form: FormData) => Promise<SubmitGigResult>;

function setup(submit = vi.fn<Submit>(async () => submitted())) {
  render(<GigForm submit={submit} venues={VENUES} />);
  return submit;
}

const submitted = (): SubmitGigResult => ({ status: "submitted", title: "The Mavis Crane Band" });

const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });

function fillIn() {
  type("Title", "The Mavis Crane Band");
  type("Date", NEXT_WEEK);
  type("Start time", "20:00");
  type("Venue", "venue-old-mill");
  type("Price (optional)", "$10");
  type("Description", "Slide guitar. Doors at 7.");
}

function choosePhoto(file: File) {
  const input = field("Photo (optional)") as HTMLInputElement;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

// A 1x1 PNG's first bytes are enough: the browser only checks the size and type.
const png = () =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "gig.png", { type: "image/png" });

/** Presses Submit for review, which takes focus first, as a click or a key press on it does. */
async function submit() {
  const button = screen.getByRole("button", { name: /Submit for review|Sending/ });
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
}

/** What the form sent the Server Function, as plain entries. */
function sent(fn: ReturnType<typeof setup>, call = 0): Record<string, FormDataEntryValue> {
  return Object.fromEntries((fn.mock.calls[call][0] as FormData).entries());
}

describe("GigForm for a venue's director", () => {
  const RIVERSIDE = { id: "venue-riverside", name: "The Riverside Tap" };

  function setupVenue(submit = vi.fn<Submit>(async () => submitted())) {
    render(<GigForm submit={submit} venue={RIVERSIDE} />);
    return submit;
  }

  function fillInEvent(title: string) {
    type("Title", title);
    type("Date", NEXT_WEEK);
    type("Start time", "20:00");
    type("Description", "Slide guitar. Doors at 7.");
  }

  it("shows the venue, with nothing to choose and no way to enter another", () => {
    setupVenue();
    expect(screen.getByText("The Riverside Tap")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(/Somewhere else/)).toBeNull();
    expect(screen.queryByRole("group", { name: "The venue" })).toBeNull();
  });

  it("sends each event at that venue, one after another", async () => {
    const submitFn = setupVenue();
    fillInEvent("First night");
    await submit();
    await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
    expect(sent(submitFn)).toEqual({
      title: "First night",
      date: NEXT_WEEK,
      time: "20:00",
      venue: "venue-riverside",
      price: "",
      description: "Slide guitar. Doors at 7.",
      photoAlt: "",
    });
    await waitFor(() => expect(field("Title")).toHaveValue(""));

    // Clearing the form for the next one keeps the venue.
    fillInEvent("Second night");
    await submit();
    await waitFor(() => expect(submitFn).toHaveBeenCalledTimes(2));
    expect(sent(submitFn, 1)).toMatchObject({ title: "Second night", venue: "venue-riverside" });
  });

  it("shows a refusal about the venue on the form, since no field can be corrected", async () => {
    const message = GIG_MESSAGES.venueUnknown;
    setupVenue(vi.fn<Submit>(async () => ({ status: "error", field: "venue", message })));
    fillInEvent("First night");
    await submit();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(message));
    expect(field("Title")).toHaveValue("First night");
  });
});

describe("GigForm", () => {
  it("lists the venues by name, with Somewhere else last", () => {
    setup();
    const options = within(field("Venue")).getAllByRole("option");
    expect(options.map((option) => [option.getAttribute("value"), option.textContent])).toEqual([
      ["", "Choose a venue"],
      ["venue-blue-room", "Blue Room"],
      ["venue-old-mill", "Old Mill Music Hall"],
      ["new", "Somewhere else (enter the venue)"],
    ]);
  });

  it("sends a gig at a listed venue and says it's waiting for an editor", async () => {
    const submitFn = setup();
    fillIn();
    await submit();

    await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
    expect(sent(submitFn)).toEqual({
      title: "The Mavis Crane Band",
      date: NEXT_WEEK,
      time: "20:00",
      venue: "venue-old-mill",
      price: "$10",
      description: "Slide guitar. Doors at 7.",
      photoAlt: "",
    });
    // The status region is always in the page, empty until the gig is sent: wait for its text.
    const status = screen.getByRole("status");
    await waitFor(() =>
      expect(status).toHaveTextContent(
        "Thanks! “The Mavis Crane Band” is waiting for an editor. Once it’s published, it shows on the events calendar.",
      ),
    );
    expect(within(status).getByRole("link", { name: "events calendar" })).toHaveAttribute(
      "href",
      "/events",
    );
    // Ready for another gig.
    expect(field("Title")).toHaveValue("");
    expect(field("Venue")).toHaveValue("");
  });

  it("asks for a new venue's details only when Somewhere else is chosen, and sends them", async () => {
    const submitFn = setup();
    expect(screen.queryByRole("group", { name: "The venue" })).toBeNull();
    fillIn();
    type("Venue", "new");
    const group = screen.getByRole("group", { name: "The venue" });
    fireEvent.change(within(group).getByLabelText("Venue name"), {
      target: { value: "The Blue Room" },
    });
    fireEvent.change(within(group).getByLabelText("Address"), {
      target: { value: "12 Main Street\nEureka Springs" },
    });
    fireEvent.change(within(group).getByLabelText("Map link (optional)"), {
      target: { value: "https://maps.example.com/blue-room" },
    });
    await submit();

    await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
    expect(sent(submitFn)).toMatchObject({
      venue: "new",
      venueName: "The Blue Room",
      venueAddress: "12 Main Street\nEureka Springs",
      venueMapUrl: "https://maps.example.com/blue-room",
    });
    // Back to the list once it's sent.
    await waitFor(() => expect(screen.queryByRole("group", { name: "The venue" })).toBeNull());
  });

  it("sends the photo with its description", async () => {
    const submitFn = setup();
    fillIn();
    const photo = png();
    choosePhoto(photo);
    type("Photo description", "The band on stage");
    await submit();

    await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
    expect(sent(submitFn)).toMatchObject({ photo, photoAlt: "The band on stage" });
  });

  it("moves focus to the first field to fix, whose description then holds the message", async () => {
    const submitFn = setup();
    await submit();
    expect(field("Title")).toHaveFocus();
    expect(field("Title")).toHaveAccessibleDescription(
      expect.stringContaining(GIG_MESSAGES.titleMissing),
    );

    fillIn();
    type("Venue", "new");
    await submit();
    expect(field("Venue name")).toHaveFocus();
    expect(field("Venue name")).toHaveAccessibleDescription(GIG_MESSAGES.venueNameMissing);

    type("Venue", "venue-old-mill");
    choosePhoto(png());
    await submit();
    expect(field("Photo description")).toHaveFocus();
    expect(field("Photo description")).toHaveAccessibleDescription(
      expect.stringContaining(GIG_MESSAGES.photoAltMissing),
    );
    expect(submitFn).not.toHaveBeenCalled();
  });

  it("checks the photo before sending anything", async () => {
    const submitFn = setup();
    fillIn();
    choosePhoto(new File(["gif"], "gig.gif", { type: "image/gif" }));
    type("Photo description", "The band");
    await submit();
    expect(field("Photo (optional)")).toHaveFocus();
    expect(field("Photo (optional)")).toHaveAccessibleDescription(
      expect.stringContaining(GIG_MESSAGES.photoType),
    );
    expect(submitFn).not.toHaveBeenCalled();
  });

  it("shows the server's answer on the field it names, or under the button", async () => {
    const submitFn = setup(
      vi
        .fn<Submit>(async () => submitted())
        .mockResolvedValueOnce({
          status: "error",
          field: "venue",
          message: GIG_MESSAGES.venueUnknown,
        })
        .mockResolvedValueOnce({ status: "error", field: null, message: GIG_MESSAGES.renew }),
    );
    fillIn();
    const read = readOnFocus(field("Venue"));
    await submit();
    await waitFor(() => expect(field("Venue")).toHaveFocus());
    expect(read).toEqual([GIG_MESSAGES.venueUnknown]);
    expect(field("Venue")).toHaveAccessibleDescription(GIG_MESSAGES.venueUnknown);

    await submit();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(GIG_MESSAGES.renew));
    expect(submitFn).toHaveBeenCalledTimes(2);
  });

  it.each([GIG_MESSAGES.pendingFull, GIG_MESSAGES.tooSoon, GIG_MESSAGES.dayFull])(
    "keeps the gig when a limit stops it: %s",
    async (message) => {
      setup(vi.fn<Submit>(async () => ({ status: "error", field: null, message })));
      fillIn();
      await submit();
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(message));
      // The member can send it later, as it is.
      expect(field("Title")).toHaveValue("The Mavis Crane Band");
      expect(field("Venue")).toHaveValue("venue-old-mill");
    },
  );

  it("asks the member to try again when the request doesn't get through", async () => {
    setup(vi.fn(async () => Promise.reject(new Error("Failed to fetch"))));
    fillIn();
    await submit();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(GIG_MESSAGES.unavailable),
    );
    // Nothing was lost: the member can send it again.
    expect(field("Title")).toHaveValue("The Mavis Crane Band");
  });

  it("labels every field, and says the start time is Central Time", () => {
    setup();
    for (const label of [
      "Title",
      "Date",
      "Start time",
      "Venue",
      "Price (optional)",
      "Description",
      "Photo (optional)",
      "Photo description",
    ]) {
      expect(field(label), label).toBeInTheDocument();
    }
    expect(field("Start time")).toHaveAccessibleDescription("Central Time.");
    expect(field("Photo (optional)")).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
  });
});
