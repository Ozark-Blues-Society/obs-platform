import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LISTING_MESSAGES,
  type PreparePhotosResult,
  type SubmitListingResult,
} from "@/lib/listings/listing-state";
import { readOnFocus } from "@/lib/testing/read-on-focus";
import { ListingForm } from "./listing-form";

// The browser makes the photos smaller (e2e/listings.spec.ts checks the real thing): here the
// stand-in gives back a small JPEG that names the photo it came from, or null for a file it can't
// read.
const shrink = vi.hoisted(() => vi.fn<(photo: Blob, longest: number) => Promise<Blob | null>>());
vi.mock("@/lib/photos/shrink-photo", () => ({ shrinkPhoto: shrink }));

beforeEach(() => {
  shrink.mockReset();
  shrink.mockImplementation(async (photo) =>
    photo.type.startsWith("image/")
      ? new File(["smaller"], `small ${(photo as File).name}`, { type: "image/jpeg" })
      : null,
  );
});

function setup(overrides: Partial<Parameters<typeof ListingForm>[0]> = {}) {
  const props = {
    prepare: vi.fn(async (photos: object[]): Promise<PreparePhotosResult> => ({
      status: "ready",
      uploads: photos.map((_, n) => ({
        path: `member/${n + 1}.jpg`,
        uploadUrl: `http://storage/${n + 1}`,
      })),
    })),
    upload: vi.fn(async () => {}),
    submit: vi.fn(async (): Promise<SubmitListingResult> => ({
      status: "submitted",
      title: "Tweed-style amp",
    })),
    phone: null as string | null,
    ...overrides,
  };
  render(<ListingForm {...props} />);
  return props;
}

function fillIn(photos: { [number: number]: File } = {}) {
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "gear" } });
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Tweed-style amp" } });
  fireEvent.change(screen.getByLabelText("Details"), { target: { value: "Hand-wired." } });
  fireEvent.change(screen.getByLabelText("Price (optional)"), { target: { value: "650" } });
  for (const [number, file] of Object.entries(photos)) {
    const input = photoInput(Number(number));
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    fireEvent.change(input);
  }
}

const photoInput = (number: number) => screen.getByLabelText<HTMLInputElement>(`Photo ${number}`);
const photo = (name: string, type = "image/jpeg") => new File(["as taken"], name, { type });

/** Presses Submit for review, which takes focus first, as a click or a key press on it does. */
async function submit() {
  const button = screen.getByRole("button", { name: /Submit for review|Sending/ });
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
}

describe("ListingForm", () => {
  it("sends a listing without a photo and says it's waiting for a moderator", async () => {
    const props = setup();
    fillIn();
    await submit();

    await waitFor(() => expect(props.submit).toHaveBeenCalledOnce());
    expect(props.submit).toHaveBeenCalledWith({
      category: "gear",
      title: "Tweed-style amp",
      body: "Hand-wired.",
      price: "650",
      contactPref: "email",
      photoPaths: [],
    });
    expect(props.prepare).not.toHaveBeenCalled();
    expect(props.upload).not.toHaveBeenCalled();
    // The status region is always in the page, empty until the listing is sent: wait for its text.
    const status = screen.getByRole("status");
    await waitFor(() =>
      expect(status).toHaveTextContent(
        "Thanks! “Tweed-style amp” is waiting for a moderator. We’ll email you once it’s been reviewed, and My listings shows where it stands.",
      ),
    );
    expect(within(status).getByRole("link", { name: "My listings" })).toHaveAttribute(
      "href",
      "/account/listings",
    );
    // Ready for another listing.
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.getByLabelText("Category")).toHaveValue("");
  });

  it("takes up to three photos, and says what happens to them", () => {
    setup();
    const photos = screen.getByRole("group", { name: "Photos (optional)" });
    expect(photos).toHaveAccessibleDescription(/^Up to 3 JPEG, PNG or WebP photos\./);
    expect(photos).toHaveAccessibleDescription(
      /made smaller .* where they were taken, is left out/,
    );
    expect(within(photos).getAllByLabelText(/^Photo \d$/)).toHaveLength(3);
  });

  it.each([
    ["one photo", { 1: photo("amp.jpg") }, ["amp.jpg"]],
    ["one photo, in the last place", { 3: photo("amp.jpg") }, ["amp.jpg"]],
    [
      "three photos",
      { 1: photo("front.jpg"), 2: photo("back.png", "image/png"), 3: photo("knobs.jpg") },
      ["front.jpg", "back.png", "knobs.jpg"],
    ],
  ])("makes %s smaller, uploads each to its own link, then sends them", async (...given) => {
    const [, chosen, names] = given;
    const upload = vi.fn<(url: string, photo: Blob) => Promise<void>>(async () => {});
    const props = setup({ upload });
    fillIn(chosen);
    await submit();

    await waitFor(() => expect(props.submit).toHaveBeenCalledOnce());
    expect(shrink.mock.calls.map(([file, side]) => [(file as File).name, side])).toEqual(
      names.map((name) => [name, 1600]),
    );
    // Only the smaller ones leave the browser.
    expect(props.prepare).toHaveBeenCalledExactlyOnceWith(
      names.map(() => ({ size: "smaller".length, type: "image/jpeg" })),
    );
    expect(upload.mock.calls.map(([url, file]) => [url, (file as File).name])).toEqual(
      names.map((name, n) => [`http://storage/${n + 1}`, `small ${name}`]),
    );
    expect(props.submit).toHaveBeenCalledWith(
      expect.objectContaining({ photoPaths: names.map((_, n) => `member/${n + 1}.jpg`) }),
    );
  });

  it("sends the listing only once every photo has been uploaded", async () => {
    const arrived: (() => void)[] = [];
    const upload = vi.fn(() => new Promise<void>((resolve) => arrived.push(resolve)));
    const props = setup({ upload });
    fillIn({ 1: photo("front.jpg"), 2: photo("back.jpg") });
    await submit();
    await waitFor(() => expect(arrived).toHaveLength(2));

    await act(async () => arrived[0]());
    expect(props.submit).not.toHaveBeenCalled();
    await act(async () => arrived[1]());
    expect(props.submit).toHaveBeenCalledOnce();
  });

  it("moves focus to the first field to fix, whose description then holds the message", async () => {
    const props = setup();
    await submit();
    const category = screen.getByLabelText("Category");
    expect(category).toHaveFocus();
    expect(category).toHaveAccessibleDescription(
      expect.stringContaining(LISTING_MESSAGES.categoryMissing),
    );

    fillIn();
    fireEvent.change(screen.getByLabelText("Price (optional)"), { target: { value: "cheap" } });
    await submit();
    const price = screen.getByLabelText("Price (optional)");
    expect(price).toHaveFocus();
    expect(price).toHaveAccessibleDescription(
      expect.stringContaining(LISTING_MESSAGES.priceInvalid),
    );
    expect(props.submit).not.toHaveBeenCalled();
  });

  it("reads every photo before uploading anything, and names the one that can't be read", async () => {
    const props = setup();
    fillIn({ 1: photo("amp.jpg"), 2: photo("receipt.pdf", "application/pdf") });
    const read = readOnFocus(photoInput(2));
    await submit();
    await waitFor(() => expect(photoInput(2)).toHaveFocus());
    expect(read).toEqual([LISTING_MESSAGES.photoUnreadable]);
    expect(photoInput(2)).toHaveAccessibleDescription(LISTING_MESSAGES.photoUnreadable);
    expect(photoInput(1)).not.toHaveAccessibleDescription();
    expect(props.prepare).not.toHaveBeenCalled();
  });

  it("announces the message when focus is already on the field to fix", async () => {
    setup();
    fillIn();
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "   " } });
    title.focus();
    await act(async () => {
      fireEvent.submit(title.closest("form") as HTMLFormElement);
    });
    expect(screen.getByRole("alert")).toHaveTextContent(LISTING_MESSAGES.titleMissing);
  });

  it("offers no phone contact when the profile has no phone number", async () => {
    setup();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(
      screen.getByText(/People will contact you by email, through this website/),
    ).toBeInTheDocument();
  });

  it("offers phone contact at the profile's number, says it's public, and sends the choice", async () => {
    const props = setup({ phone: "(479) 555-0119" });
    expect(screen.getByLabelText(/By email, through this website/)).toBeChecked();
    fillIn();
    // The number shows to everyone who views the listing (decision 0025), and the choice says so.
    const byPhone = screen.getByLabelText(
      "By phone, at (479) 555-0119 (the number on your profile). Your number will be shown publicly: anyone who views the listing sees it, members or not.",
    );
    expect(byPhone).not.toBeChecked();
    fireEvent.click(byPhone);
    await submit();
    await waitFor(() =>
      expect(props.submit).toHaveBeenCalledWith(expect.objectContaining({ contactPref: "phone" })),
    );
  });

  it("says only members see the number of a listing in Member Connect", async () => {
    setup({ phone: "(479) 555-0119" });
    const category = screen.getByLabelText("Category");
    expect(category).toHaveAccessibleDescription(
      expect.stringContaining("Member Connect is for members only"),
    );
    const shownPublicly = () => screen.queryByLabelText(/Your number will be shown publicly/);
    expect(shownPublicly()).toBeInTheDocument();

    fireEvent.change(category, { target: { value: "member_connect" } });
    fireEvent.click(
      screen.getByLabelText(
        "By phone, at (479) 555-0119 (the number on your profile). Your number will be shown to members: every member who views the listing sees it.",
      ),
    );
    expect(shownPublicly()).toBeNull();

    // Changing their mind about the category changes who will see it, and the choice says so.
    fireEvent.change(category, { target: { value: "musicians_wanted" } });
    expect(shownPublicly()).toBeChecked();

    // A sent listing leaves an empty form, with nothing left of the last one's category.
    fireEvent.change(category, { target: { value: "member_connect" } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Carpool" } });
    fireEvent.change(screen.getByLabelText("Details"), { target: { value: "Two seats." } });
    await submit();
    await waitFor(() => expect(category).toHaveValue(""));
    expect(shownPublicly()).toBeInTheDocument();
  });

  it("shows the server's message on its field, or for the whole form", async () => {
    const submitListing = vi.fn(async (): Promise<SubmitListingResult> => ({
      status: "error",
      field: "title",
      message: LISTING_MESSAGES.titleTooLong,
    }));
    setup({ submit: submitListing });
    fillIn();
    await submit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveFocus());
    expect(screen.getByLabelText("Title")).toHaveAccessibleDescription(
      expect.stringContaining(LISTING_MESSAGES.titleTooLong),
    );

    submitListing.mockResolvedValueOnce({
      status: "error",
      field: null,
      message: LISTING_MESSAGES.renew,
    });
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(LISTING_MESSAGES.renew);
  });

  it("keeps what was typed when the photos are refused, or a request doesn't get through", async () => {
    const prepare = vi
      .fn<() => Promise<PreparePhotosResult>>()
      .mockResolvedValueOnce({ status: "error", message: LISTING_MESSAGES.photosTooBig })
      .mockRejectedValueOnce(new Error("Failed to fetch"));
    const props = setup({ prepare });
    fillIn({ 1: photo("amp.jpg") });
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(LISTING_MESSAGES.photosTooBig);
    await submit();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(LISTING_MESSAGES.unavailable),
    );
    expect(screen.getByLabelText("Title")).toHaveValue("Tweed-style amp");
    expect(props.upload).not.toHaveBeenCalled();
    expect(props.submit).not.toHaveBeenCalled();
  });

  it("keeps the button focusable but unavailable while sending, and ignores a second press", async () => {
    let answer: (result: SubmitListingResult) => void = () => {};
    const props = setup({
      submit: vi.fn(
        () =>
          new Promise<SubmitListingResult>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    fillIn();
    await submit();
    const button = screen.getByRole("button", { name: "Sending…" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    await submit();
    await act(async () => answer({ status: "submitted", title: "Tweed-style amp" }));
    expect(await screen.findByRole("button", { name: "Submit for review" })).toBeInTheDocument();
    expect(props.submit).toHaveBeenCalledOnce();
  });
});
