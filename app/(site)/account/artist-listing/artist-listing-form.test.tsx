import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ARTIST_LISTING_MESSAGES,
  type MyArtistListing,
  type SaveArtistListingResult,
} from "@/lib/artists/artist-listing-state";
import { readOnFocus } from "@/lib/testing/read-on-focus";
import { ArtistListingForm } from "./artist-listing-form";

// The browser makes the photo smaller (e2e/artist-listing.spec.ts checks the real one): here the
// stand-in gives back a small JPEG, or null for a file it can't read.
const shrink = vi.hoisted(() => vi.fn<(photo: Blob, longest: number) => Promise<Blob | null>>());
vi.mock("@/lib/photos/shrink-photo", () => ({ shrinkPhoto: shrink }));

const LISTING: MyArtistListing = {
  actName: "The Mavis Crane Band",
  photoPath: "a/b.jpg",
  contactEmail: "booking@maviscrane.example",
  contactPhone: null,
  website: "https://www.maviscrane.example/",
  socialLinks: ["https://www.facebook.com/maviscrane", "https://instagram.com/maviscrane"],
  optedOut: false,
  hidden: false,
};
const SAVED: SaveArtistListingResult = { status: "saved", message: "Saved. It's public." };

type Save = (form: FormData) => Promise<SaveArtistListingResult>;

function setup({
  listing = null,
  photoUrl = null,
  save = vi.fn<Save>(async () => SAVED),
}: {
  listing?: MyArtistListing | null;
  photoUrl?: string | null;
  save?: ReturnType<typeof vi.fn<Save>>;
} = {}) {
  render(<ArtistListingForm save={save} listing={listing} photoUrl={photoUrl} />);
  return save;
}

const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const photoInput = () => field(/photo \(optional\)/i as unknown as string) as HTMLInputElement;

function choosePhoto(file: File) {
  const input = photoInput();
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

const ORIGINAL = new File(["original bytes, with where it was taken"], "IMG_0001.jpg", {
  type: "image/jpeg",
});
const SMALLER = new Blob(["smaller"], { type: "image/jpeg" });
const SMALL_COPY = new Blob(["small copy"], { type: "image/jpeg" });

/** Presses Save, which takes focus first, as a click or a key press on it does. */
async function save() {
  const button = screen.getByRole("button", { name: /Save your listing|Saving/ });
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
}

const sent = (fn: ReturnType<typeof vi.fn<Save>>, call = 0) =>
  Object.fromEntries((fn.mock.calls[call][0] as FormData).entries());

beforeEach(() => {
  shrink.mockReset();
  shrink.mockResolvedValue(SMALLER);
});

describe("ArtistListingForm", () => {
  it("starts with the listing as it's saved", () => {
    setup({ listing: LISTING, photoUrl: "https://photo.example/signed" });
    expect(field("Act name")).toHaveValue("The Mavis Crane Band");
    expect(field("Email address (optional)")).toHaveValue("booking@maviscrane.example");
    expect(field("Phone number (optional)")).toHaveValue("");
    expect(field("Website (optional)")).toHaveValue("https://www.maviscrane.example/");
    expect(field("Social links (optional)")).toHaveValue(
      "https://www.facebook.com/maviscrane\nhttps://instagram.com/maviscrane",
    );
    expect(screen.getByRole("img", { name: "Your listing's photo now" })).toHaveAttribute(
      "src",
      "https://photo.example/signed",
    );
  });

  it("tells members under 18 they need a parent's or guardian's permission, with the contact details", () => {
    setup();
    const contact = screen.getByRole("group", { name: "How people reach you" });
    expect(contact).toHaveAccessibleDescription(
      /If you’re under 18, you need a parent’s or guardian’s permission to publish your contact details/,
    );
    expect(within(contact).getAllByRole("textbox")).toHaveLength(4);
  });

  it("sends what the artist wrote, and says where the listing stands", async () => {
    const saveFn = setup();
    type("Act name", "The Mavis Crane Band");
    type("Website (optional)", "maviscrane.example");
    await save();
    await waitFor(() => expect(saveFn).toHaveBeenCalledOnce());
    expect(sent(saveFn)).toEqual({
      actName: "The Mavis Crane Band",
      contactEmail: "",
      contactPhone: "",
      website: "maviscrane.example",
      socialLinks: "",
    });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Saved. It's public."),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["a new listing", null, true],
    ["one in the directory", LISTING, true],
    ["one its artist has opted out", { ...LISTING, optedOut: true }, false],
    ["one an administrator has hidden", { ...LISTING, hidden: true }, false],
  ])(
    "links to the directory once %s is saved, if it's there: %s",
    async (_what, listing, there) => {
      setup({ listing });
      type("Act name", "The Mavis Crane Band");
      type("Website (optional)", "maviscrane.example");
      await save();
      const outcome = screen.getByRole("status");
      await waitFor(() => expect(outcome).toHaveTextContent("Saved."));
      const links = within(outcome).getAllByRole("link");
      expect(links.map((link) => link.getAttribute("href"))).toEqual(
        there ? ["/artists", "/account"] : ["/account"],
      );
    },
  );

  it("puts a problem on its field and moves there, without asking the server", async () => {
    const saveFn = setup();
    type("Act name", "The Mavis Crane Band");
    await save();
    const email = field("Email address (optional)");
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription(ARTIST_LISTING_MESSAGES.contactMissing);
    expect(saveFn).not.toHaveBeenCalled();
  });

  it("sends a smaller photo and a small copy of it, never the file itself", async () => {
    const saveFn = setup({ listing: LISTING });
    shrink.mockResolvedValueOnce(SMALLER).mockResolvedValueOnce(SMALL_COPY);
    choosePhoto(ORIGINAL);
    await save();
    await waitFor(() => expect(saveFn).toHaveBeenCalledOnce());
    expect(shrink.mock.calls).toEqual([
      [ORIGINAL, 1200],
      [SMALLER, 320],
    ]);
    const { photo, smallPhoto } = sent(saveFn) as Record<string, File>;
    expect(await photo.text()).toBe("smaller");
    expect(photo.name).toBe("photo.jpg");
    expect(await smallPhoto.text()).toBe("small copy");
  });

  it("sends the photo without a small copy when the browser can't make one", async () => {
    const saveFn = setup({ listing: LISTING });
    shrink.mockResolvedValueOnce(SMALLER).mockResolvedValueOnce(null);
    choosePhoto(ORIGINAL);
    await save();
    await waitFor(() => expect(saveFn).toHaveBeenCalledOnce());
    expect(await (sent(saveFn).photo as File).text()).toBe("smaller");
    expect(sent(saveFn)).not.toHaveProperty("smallPhoto");
  });

  it("keeps the photo and the rest when a field needs fixing, and sends them next time", async () => {
    const saveFn = setup({
      listing: { ...LISTING, contactEmail: null, website: null, socialLinks: [] },
    });
    choosePhoto(ORIGINAL);
    await save();
    await waitFor(() => expect(field("Email address (optional)")).toHaveFocus());
    expect(saveFn).not.toHaveBeenCalled();
    type("Email address (optional)", "booking@maviscrane.example");
    await save();
    await waitFor(() => expect(saveFn).toHaveBeenCalledOnce());
    expect(sent(saveFn)).toMatchObject({
      actName: "The Mavis Crane Band",
      contactEmail: "booking@maviscrane.example",
    });
    expect(await (sent(saveFn).photo as File).text()).toBe("smaller");
  });

  it("says when the photo can't be read, or is still too big", async () => {
    const saveFn = setup({ listing: LISTING });
    choosePhoto(ORIGINAL);
    shrink.mockResolvedValueOnce(null);
    const read = readOnFocus(photoInput());
    await save();
    await waitFor(() => expect(photoInput()).toHaveFocus());
    expect(read).toEqual([expect.stringContaining(ARTIST_LISTING_MESSAGES.photoUnreadable)]);
    expect(photoInput()).toHaveAccessibleDescription(
      expect.stringContaining(ARTIST_LISTING_MESSAGES.photoUnreadable),
    );
    shrink.mockResolvedValueOnce(new Blob([new Uint8Array(4 * 1024 * 1024 + 1)]));
    await save();
    await waitFor(() =>
      expect(photoInput()).toHaveAccessibleDescription(
        expect.stringContaining(ARTIST_LISTING_MESSAGES.photoTooBig),
      ),
    );
    expect(saveFn).not.toHaveBeenCalled();
  });

  it("removes the saved photo only when asked, and a new photo wins", async () => {
    const saveFn = setup({ listing: LISTING, photoUrl: "https://photo.example/signed" });
    const remove = screen.getByRole("checkbox", { name: "Remove this photo" }) as HTMLInputElement;
    fireEvent.click(remove);
    await save();
    await waitFor(() => expect(saveFn).toHaveBeenCalledOnce());
    expect(sent(saveFn)).toMatchObject({ removePhoto: "on" });
    // Saved, so the next save starts from the photo as it now is.
    expect(remove.checked).toBe(false);

    fireEvent.click(remove);
    choosePhoto(ORIGINAL);
    await save();
    await waitFor(() => expect(saveFn).toHaveBeenCalledTimes(2));
    expect(sent(saveFn, 1)).not.toHaveProperty("removePhoto");
  });

  it("shows the server's answer on its field, or on the form, and keeps what was typed", async () => {
    const saveFn = vi
      .fn<Save>()
      .mockResolvedValueOnce({
        status: "error",
        field: "website",
        message: ARTIST_LISTING_MESSAGES.websiteInvalid,
      })
      .mockRejectedValueOnce(new Error("offline"));
    setup({ listing: LISTING, save: saveFn });
    type("Act name", "Mavis Crane");
    await save();
    await waitFor(() => expect(field("Website (optional)")).toHaveFocus());
    expect(field("Website (optional)")).toHaveAccessibleDescription(
      expect.stringContaining(ARTIST_LISTING_MESSAGES.websiteInvalid),
    );
    await save();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(ARTIST_LISTING_MESSAGES.unavailable),
    );
    expect(field("Act name")).toHaveValue("Mavis Crane");
  });
});
