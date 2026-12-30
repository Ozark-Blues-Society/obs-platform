"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  CheckboxField,
  Fieldset,
  FormError,
  SuccessBox,
  TextField,
  TextareaField,
} from "@/components/ui/form-fields";
import {
  ACT_NAME_MAX_LENGTH,
  ARTIST_LISTING_MESSAGES,
  PHOTO_LONGEST_SIDE,
  SMALL_PHOTO_LONGEST_SIDE,
  SOCIAL_LINKS_MAX,
  TEXT_FIELDS,
  WEB_ADDRESS_MAX_LENGTH,
  checkArtistListing,
  readArtistListingForm,
  type ArtistListingField,
  type MyArtistListing,
  type SaveArtistListingResult,
} from "@/lib/artists/artist-listing-state";
import { MAX_PHOTO_BYTES } from "@/lib/gigs/gig-state";
import { PHOTO_TYPES } from "@/lib/listings/listing-state";
import { shrinkPhoto } from "@/lib/photos/shrink-photo";
import { ACCOUNT_PATH, ARTISTS_PATH } from "@/lib/site/navigation";

// The Server Function arrives as a prop (from page.tsx), so the form can be tested on its own.
type Props = {
  save: (form: FormData) => Promise<SaveArtistListingResult>;
  /** The listing as it's saved, or null before the first save. */
  listing: MyArtistListing | null;
  /** A link to the saved photo: null when there's none, or it can't be shown. */
  photoUrl: string | null;
};

type State =
  | { status: "idle" }
  // `attempt` counts the failures, so a repeat of the last one is still a new alert (fieldError).
  | {
      status: "error";
      field: ArtistListingField | null;
      message: string;
      announce: boolean;
      attempt: number;
    }
  | { status: "saved"; message: string };

const typed = (value: unknown) => (typeof value === "string" ? value : "");

/** The form's own control for `field`. */
const controlOf = (form: HTMLFormElement | null, field: ArtistListingField) =>
  form?.querySelector<HTMLElement>(`[name="${field}"]`) ?? null;

/**
 * An Artist member's listing for the public Artist Directory (decision 0041): their act's name, a
 * photo, and how to reach them. The browser makes the photo smaller before it's sent, which leaves
 * out what the camera wrote in it, such as where it was taken (lib/photos/shrink-photo.ts).
 */
export function ArtistListingForm({ save, listing, photoUrl }: Props) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const failures = useRef(0);
  const contactNoteId = useId();
  // While the form is saving, the last try's message is hidden: it isn't this try's outcome, and
  // the next message is then a new element, which screen readers read out even when it's the same.
  const outcome: State = pending ? { status: "idle" } : state;
  // A field's message, as an alert when focus couldn't move to the field (see `fail`). The key
  // makes each failure's alert a new element, which screen readers announce.
  const fieldError = (field: ArtistListingField) => {
    if (outcome.status !== "error" || outcome.field !== field) return undefined;
    const { announce, attempt, message } = outcome;
    return (
      <span key={announce ? `alert-${attempt}` : "text"} role={announce ? "alert" : undefined}>
        {message}
      </span>
    );
  };

  // When a check fails, focus goes to the field to fix, after the message has rendered: the
  // field's description then includes it, so screen readers read it out. A photo's message shows
  // once `pending` ends, a moment after the state changes.
  useEffect(() => {
    if (pending || state.status !== "error" || !state.field) return;
    controlOf(formRef.current, state.field)?.focus();
  }, [state, pending]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const draft = readArtistListingForm(new FormData(form));
    const input = form.elements.namedItem("photo");
    const photoInput = input instanceof HTMLInputElement ? input : null;
    const removeInput = form.elements.namedItem("removePhoto");
    const remove = removeInput instanceof HTMLInputElement ? removeInput : null;
    // Focus can't move to a field that already has it, and nothing would be read out, so that
    // message is announced instead.
    const fail = (field: ArtistListingField | null, message: string) => {
      const control = field ? controlOf(form, field) : null;
      setState({
        status: "error",
        field: control ? field : null,
        message,
        announce: control !== null && control === document.activeElement,
        attempt: ++failures.current,
      });
    };

    const checked = checkArtistListing(draft);
    if ("field" in checked) return fail(checked.field, checked.message);
    const photo = photoInput?.files?.[0] ?? null;

    startTransition(async () => {
      // Only what's sent goes in: the chosen file itself never leaves the browser.
      const data = new FormData();
      for (const name of TEXT_FIELDS) data.set(name, typed(draft[name]));
      if (photo) {
        const smaller = await shrinkPhoto(photo, PHOTO_LONGEST_SIDE);
        if (!smaller) return fail("photo", ARTIST_LISTING_MESSAGES.photoUnreadable);
        if (smaller.size > MAX_PHOTO_BYTES) {
          return fail("photo", ARTIST_LISTING_MESSAGES.photoTooBig);
        }
        data.set("photo", smaller, "photo.jpg");
        // For thumbnails. Without it, they show the photo itself.
        const small = await shrinkPhoto(smaller, SMALL_PHOTO_LONGEST_SIDE);
        if (small) data.set("smallPhoto", small, "small.jpg");
      } else if (remove?.checked) {
        data.set("removePhoto", "on");
      }
      let result: SaveArtistListingResult;
      try {
        result = await save(data);
      } catch {
        // The request didn't get through, or the server couldn't answer it.
        return fail(null, ARTIST_LISTING_MESSAGES.unavailable);
      }
      if (result.status === "error") return fail(result.field, result.message);
      // The page now shows the saved photo, so the next save doesn't send it again.
      if (photoInput) photoInput.value = "";
      if (remove) remove.checked = false;
      setState(result);
    });
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="mt-6 flex max-w-xl flex-col gap-5"
    >
      <TextField
        name="actName"
        label="Act name"
        hint="Your band's name, or yours if you perform solo."
        error={fieldError("actName")}
        defaultValue={listing?.actName ?? ""}
        maxLength={ACT_NAME_MAX_LENGTH}
        autoComplete="off"
        required
      />
      <div className="flex flex-col gap-3">
        {photoUrl && (
          <>
            {/* A private photo through a short-lived link, so not next/image: its optimizer would
                keep the photo at an address anyone could open. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoUrl}
              alt="Your listing's photo now"
              className="max-h-64 w-auto max-w-full self-start rounded-card border border-line object-contain"
            />
            <CheckboxField name="removePhoto" label="Remove this photo" />
          </>
        )}
        <TextField
          type="file"
          name="photo"
          label={photoUrl ? "A new photo (optional)" : "Photo (optional)"}
          hint="A JPEG, PNG or WebP photo of your act. It also shows on the Events page, beside the gigs you send in. It's made smaller before it's sent, and what your camera saved with it, such as where it was taken, is left out."
          error={fieldError("photo")}
          accept={PHOTO_TYPES}
        />
      </div>
      <Fieldset
        legend="How people reach you"
        aria-describedby={contactNoteId}
        className="rounded-lg border border-line p-4"
      >
        {/* Before the fields, not in the group's hint after them: members under 18 read it first. */}
        <p id={contactNoteId} className="mb-2.5 text-small text-ink">
          Add at least one, and only what you want everyone to see. If you&rsquo;re under 18, you
          need a parent&rsquo;s or guardian&rsquo;s permission to publish your contact details.
        </p>
        <div className="grid grid-cols-1 gap-4">
          <TextField
            type="email"
            name="contactEmail"
            label="Email address (optional)"
            error={fieldError("contactEmail")}
            defaultValue={listing?.contactEmail ?? ""}
            inputMode="email"
            autoComplete="off"
          />
          <TextField
            type="tel"
            name="contactPhone"
            label="Phone number (optional)"
            error={fieldError("contactPhone")}
            defaultValue={listing?.contactPhone ?? ""}
            autoComplete="off"
          />
          <TextField
            type="url"
            name="website"
            label="Website (optional)"
            hint="For example: www.yourband.com."
            error={fieldError("website")}
            defaultValue={listing?.website ?? ""}
            maxLength={WEB_ADDRESS_MAX_LENGTH}
            inputMode="url"
            autoComplete="off"
          />
          <TextareaField
            name="socialLinks"
            label="Social links (optional)"
            hint={`Up to ${SOCIAL_LINKS_MAX}, one on each line, such as www.facebook.com/yourband.`}
            error={fieldError("socialLinks")}
            defaultValue={listing?.socialLinks.join("\n") ?? ""}
            rows={3}
            inputMode="url"
            autoComplete="off"
          />
        </div>
      </Fieldset>
      <div>
        <Button type="submit" variant="dark" pending={pending}>
          {pending ? "Saving…" : "Save your listing"}
        </Button>
        {outcome.status === "error" && outcome.field === null && (
          <FormError key={outcome.attempt} className="mt-2">
            {outcome.message}
          </FormError>
        )}
      </div>
      {/* Always in the page, so screen readers announce the message when it appears. */}
      <div role="status">
        {outcome.status === "saved" && (
          <SuccessBox>
            <p>
              {outcome.message}{" "}
              {!listing?.optedOut && !listing?.hidden && (
                <>
                  <Link href={ARTISTS_PATH}>See the Artist Directory</Link> ·{" "}
                </>
              )}
              <Link href={ACCOUNT_PATH}>Back to My Account</Link>
            </p>
          </SuccessBox>
        )}
      </div>
    </form>
  );
}
