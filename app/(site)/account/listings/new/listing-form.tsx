"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  FormError,
  Fieldset,
  SelectField,
  SuccessBox,
  TextField,
  TextareaField,
} from "@/components/ui/form-fields";
import {
  BODY_MAX_LENGTH,
  LISTING_CATEGORIES,
  LISTING_MESSAGES,
  MAX_PHOTOS,
  PHOTO_FIELDS,
  PHOTO_LONGEST_SIDE,
  PHOTO_TYPES,
  TITLE_MAX_LENGTH,
  checkListing,
  isMembersOnly,
  type ListingDraft,
  type ListingField,
  type PreparePhotosResult,
  type SubmitListingResult,
} from "@/lib/listings/listing-state";
import { shrinkPhoto } from "@/lib/photos/shrink-photo";
import { MY_LISTINGS_PATH } from "@/lib/site/navigation";

// The Server Functions arrive as props (from page.tsx), so the form can be tested on its own.
type Props = {
  prepare: (photos: { size: number; type: string }[]) => Promise<PreparePhotosResult>;
  submit: (input: ListingDraft & { photoPaths: string[] }) => Promise<SubmitListingResult>;
  /** The phone number on the member's profile, which they may offer instead of email. */
  phone: string | null;
  /** Sends a photo to its one-time upload link. It may not arrive: `submit` checks that it did. */
  upload?: (url: string, photo: Blob) => Promise<void>;
};

type State =
  | { status: "idle" }
  // `attempt` counts the failures, so a repeat of the last one is still a new alert (fieldError).
  | {
      status: "error";
      field: ListingField | null;
      message: string;
      announce?: boolean;
      attempt: number;
    }
  | { status: "submitted"; title: string };

/** Where focus goes when a check fails on `field`: its first control, if the form shows one. */
function controlOf(form: HTMLFormElement | null, field: ListingField) {
  const control = form?.querySelector<HTMLInputElement>(`[name="${field}"]`) ?? null;
  return control && control.type !== "hidden" ? control : null;
}

/**
 * Posts a classifieds listing for a moderator to review. The browser makes its photos smaller, which
 * leaves out what the camera wrote in them, such as where they were taken
 * (lib/photos/shrink-photo.ts). They go straight from the browser to Storage, through one-time links
 * the server makes for active members (lib/listings/listing-actions.ts), so they never pass through
 * the website's server.
 */
export function ListingForm({ prepare, submit, phone, upload = putPhoto }: Props) {
  const [state, setState] = useState<State>({ status: "idle" });
  // The category chosen, for what the phone choice says; the form itself sends the field's value.
  const [category, setCategory] = useState("");
  const [contactPref, setContactPref] = useState("email");
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const failures = useRef(0);
  // While a listing is on its way, the last try's message is hidden: it isn't this try's outcome,
  // and the next message is then a new element, which screen readers read out even when it's the
  // same.
  const outcome: State = pending ? { status: "idle" } : state;
  // A field's message, as an alert when focus couldn't move to the field (see `fail`). The key
  // makes each failure's alert a new element, which screen readers announce, even if the same
  // text was there.
  const fieldError = (field: ListingField) => {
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
  // once `pending` ends, a moment after the state changes. Keyed on the state itself, so the same
  // failure twice moves focus again.
  useEffect(() => {
    if (pending || state.status !== "error" || !state.field) return;
    controlOf(formRef.current, state.field)?.focus();
  }, [state, pending]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const chosen = PHOTO_FIELDS.flatMap((field) => {
      const input = form.elements.namedItem(field);
      const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
      return file ? [{ field, file }] : [];
    });
    const text = (name: string) => {
      const value = data.get(name);
      return typeof value === "string" ? value : "";
    };
    const draft: ListingDraft = {
      category: text("category"),
      title: text("title"),
      body: text("body"),
      price: text("price"),
      contactPref: text("contactPref"),
    };
    // A message for a field the form doesn't show goes with the form's own messages. Focus can't
    // move to a field that already has it (Enter in an empty Title box), and nothing would be read
    // out, so that message is announced instead.
    const fail = (field: ListingField | null, message: string) => {
      const control = field ? controlOf(form, field) : null;
      setState({
        status: "error",
        field: control ? field : null,
        message,
        announce: control !== null && control === document.activeElement,
        attempt: ++failures.current,
      });
    };

    // The photos come last: reading them takes a moment.
    const checked = checkListing(draft, phone);
    if ("field" in checked) return fail(checked.field, checked.message);

    startTransition(async () => {
      const photos: Blob[] = [];
      // One at a time, because a phone's photo takes a lot of memory while the browser reads it.
      for (const { field, file } of chosen) {
        const photo = await shrinkPhoto(file, PHOTO_LONGEST_SIDE);
        if (!photo) return fail(field, LISTING_MESSAGES.photoUnreadable);
        photos.push(photo);
      }
      let result: SubmitListingResult;
      try {
        let photoPaths: string[] = [];
        if (photos.length > 0) {
          const prepared = await prepare(photos.map(({ size, type }) => ({ size, type })));
          if (prepared.status === "error") return fail(null, prepared.message);
          const { uploads } = prepared;
          await Promise.all(photos.map((photo, n) => upload(uploads[n].uploadUrl, photo)));
          photoPaths = uploads.map(({ path }) => path);
        }
        result = await submit({ ...draft, photoPaths });
      } catch {
        // A request didn't get through, or the server couldn't answer it.
        return fail(null, LISTING_MESSAGES.unavailable);
      }
      if (result.status === "error") return fail(result.field, result.message);
      form.reset();
      setCategory("");
      setContactPref("email");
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
      <SelectField
        name="category"
        label="Category"
        hint="Everyone sees Musicians Wanted / Available and Gear. Member Connect is for members only: find a buddy for a show, recommend an artist, or ask for help at an event."
        error={fieldError("category")}
        defaultValue=""
        onChange={(event) => setCategory(event.target.value)}
        required
      >
        <option value="" disabled>
          Choose a category
        </option>
        {LISTING_CATEGORIES.map((category) => (
          <option key={category.value} value={category.value}>
            {category.title}
          </option>
        ))}
      </SelectField>
      <TextField
        name="title"
        label="Title"
        hint="For example: Bass player wanted for a Chicago-style blues band."
        error={fieldError("title")}
        maxLength={TITLE_MAX_LENGTH}
        autoComplete="off"
        required
      />
      <TextareaField
        name="body"
        label="Details"
        hint="What you're offering or looking for, and anything people should know."
        error={fieldError("body")}
        maxLength={BODY_MAX_LENGTH}
        rows={6}
        required
      />
      <TextField
        name="price"
        label="Price (optional)"
        hint="In dollars. Leave it blank if nothing is for sale."
        error={fieldError("price")}
        inputMode="decimal"
        autoComplete="off"
      />
      <Fieldset
        legend="Photos (optional)"
        hint={`Up to ${MAX_PHOTOS} JPEG, PNG or WebP photos. They're made smaller before they're sent, and what your camera saved with them, such as where they were taken, is left out.`}
      >
        {PHOTO_FIELDS.map((field, index) => (
          <TextField
            key={field}
            type="file"
            name={field}
            label={`Photo ${index + 1}`}
            error={fieldError(field)}
            accept={PHOTO_TYPES}
          />
        ))}
      </Fieldset>
      {phone ? (
        <Fieldset legend="How should people contact you?" error={fieldError("contactPref")}>
          {[
            {
              value: "email",
              label: "By email, through this website. Your address stays private.",
            },
            // Whoever sees the live listing sees the number (decision 0025), so the choice says who
            // that is: everyone, unless the category is for members (decision 0041).
            {
              value: "phone",
              label: `By phone, at ${phone} (the number on your profile). ${
                isMembersOnly(category)
                  ? "Your number will be shown to members: every member who views the listing sees it."
                  : "Your number will be shown publicly: anyone who views the listing sees it, members or not."
              }`,
            },
          ].map((choice) => (
            <label key={choice.value} className="flex items-start gap-2">
              <input
                type="radio"
                name="contactPref"
                value={choice.value}
                checked={contactPref === choice.value}
                onChange={() => setContactPref(choice.value)}
                className="mt-1 size-4 flex-none accent-primary"
              />
              {choice.label}
            </label>
          ))}
        </Fieldset>
      ) : (
        <p className="text-sm">
          <input type="hidden" name="contactPref" value="email" />
          People will contact you by email, through this website. Your address stays private.
        </p>
      )}
      <div>
        <Button type="submit" variant="dark" pending={pending}>
          {pending ? "Sending…" : "Submit for review"}
        </Button>
        {outcome.status === "error" && outcome.field === null && (
          <FormError key={outcome.attempt} className="mt-2">
            {outcome.message}
          </FormError>
        )}
      </div>
      {/* Always in the page, so screen readers announce the message when it appears. */}
      <div role="status">
        {outcome.status === "submitted" && (
          <SuccessBox>
            <p>
              Thanks! &ldquo;{outcome.title}&rdquo; is waiting for a moderator. We&rsquo;ll email
              you once it&rsquo;s been reviewed, and{" "}
              <Link href={MY_LISTINGS_PATH}>My listings</Link> shows where it stands.
            </p>
          </SuccessBox>
        )}
      </div>
    </form>
  );
}

async function putPhoto(url: string, photo: Blob): Promise<void> {
  try {
    await fetch(url, {
      method: "PUT",
      body: photo,
      headers: { "content-type": photo.type, "x-upsert": "false" },
    });
  } catch {
    // It didn't get through. The server refuses a listing whose photos aren't all in Storage, and
    // removes the ones that are.
  }
}
