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
  DESCRIPTION_MAX_LENGTH,
  GIG_MESSAGES,
  MAP_URL_MAX_LENGTH,
  MAX_PHOTO_BYTES,
  NEW_VENUE,
  PHOTO_ALT_MAX_LENGTH,
  PHOTO_TYPES,
  PRICE_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  VENUE_ADDRESS_MAX_LENGTH,
  VENUE_NAME_MAX_LENGTH,
  checkGig,
  type GigDraft,
  type GigField,
  type SubmitGigResult,
  type VenueChoice,
} from "@/lib/gigs/gig-state";
import { EVENTS_PATH } from "@/sanity/paths";

// The Server Function arrives as a prop (from page.tsx), so the form can be tested on its own.
type Props = { submit: (form: FormData) => Promise<SubmitGigResult> } & (
  | {
      /** The venues on the list, by name. */
      venues: readonly VenueChoice[];
      venue?: undefined;
    }
  | {
      /** The one venue it can be at, for its director (backlog V-4): there's nothing to choose. */
      venue: VenueChoice;
      venues?: undefined;
    }
);

type State =
  | { status: "idle" }
  // `attempt` counts the failures, so a repeat of the last one is still a new alert (fieldError).
  | {
      status: "error";
      field: GigField | null;
      message: string;
      announce?: boolean;
      attempt: number;
    }
  | { status: "submitted"; title: string };

/** The fields the form sends as text: everything but the photo. */
const TEXT_FIELDS = [
  "title",
  "date",
  "time",
  "venue",
  "venueName",
  "venueAddress",
  "venueMapUrl",
  "price",
  "description",
  "photoAlt",
] as const;

/** Where focus goes when a check fails on `field`: its control, if the form shows it. */
function controlOf(form: HTMLFormElement | null, field: GigField) {
  return form?.querySelector<HTMLElement>(`[name="${field}"]:not([type="hidden"])`) ?? null;
}

/**
 * Sends a gig to the events calendar's editors (decision 0003), or a venue director's event at
 * their venue (decision 0030). The server checks the member and every field again, then saves it as
 * a draft that an editor reviews and publishes.
 */
export function GigForm({ submit, venues, venue: fixedVenue }: Props) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [venue, setVenue] = useState("");
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const failures = useRef(0);
  // While a gig is on its way, the last try's message is hidden: it isn't this try's outcome, and
  // the next message is then a new element, which screen readers read out even when it's the same.
  const outcome: State = pending ? { status: "idle" } : state;
  // A field's message, as an alert when focus couldn't move to the field (see `fail`). The key
  // makes each failure's alert a new element, which screen readers announce.
  const fieldError = (field: GigField) => {
    if (outcome.status !== "error" || outcome.field !== field) return undefined;
    const { announce, attempt, message } = outcome;
    return (
      <span key={announce ? `alert-${attempt}` : "text"} role={announce ? "alert" : undefined}>
        {message}
      </span>
    );
  };

  // When a check fails, focus goes to the field to fix, after the message has rendered: the
  // field's description then includes it, so screen readers read it out. A message from the server
  // shows once `pending` ends, a moment after the state changes.
  useEffect(() => {
    if (pending || state.status !== "error" || !state.field) return;
    controlOf(formRef.current, state.field)?.focus();
  }, [state, pending]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input = form.elements.namedItem("photo");
    const photo = input instanceof HTMLInputElement ? (input.files?.[0] ?? null) : null;
    // Without a photo, the file input would still send an empty file.
    if (photo) data.set("photo", photo);
    else data.delete("photo");
    const draft: GigDraft = Object.fromEntries(TEXT_FIELDS.map((name) => [name, data.get(name)]));
    // Focus can't move to a field that already has it (Enter in an empty Title box), and nothing
    // would be read out, so that message is announced instead.
    const fail = (field: GigField | null, message: string) => {
      const control = field ? controlOf(form, field) : null;
      setState({
        status: "error",
        field: control ? field : null,
        message,
        announce: control !== null && control === document.activeElement,
        attempt: ++failures.current,
      });
    };

    const checked = checkGig(draft, photo && { size: photo.size, type: photo.type }, new Date());
    if ("field" in checked) return fail(checked.field, checked.message);

    startTransition(async () => {
      let result: SubmitGigResult;
      try {
        result = await submit(data);
      } catch {
        // The request didn't get through, or the server couldn't answer it.
        return fail(null, GIG_MESSAGES.unavailable);
      }
      if (result.status === "error") return fail(result.field, result.message);
      form.reset();
      setVenue("");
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
        name="title"
        label="Title"
        hint="As the calendar should show it, for example: The Mavis Crane Band."
        error={fieldError("title")}
        maxLength={TITLE_MAX_LENGTH}
        autoComplete="off"
        required
      />
      {/* grid-cols-1: without it, a phone's one column grows to fit the browser's date field, which at
          twice the text size is wider than the screen. */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <TextField type="date" name="date" label="Date" error={fieldError("date")} required />
        <TextField
          type="time"
          name="time"
          label="Start time"
          hint="Central Time."
          error={fieldError("time")}
          required
        />
      </div>
      {fixedVenue ? (
        <div>
          <p className="text-small font-semibold text-ink">Venue</p>
          <p className="mt-1 wrap-anywhere">{fixedVenue.name}</p>
          <input type="hidden" name="venue" value={fixedVenue.id} />
        </div>
      ) : (
        <SelectField
          name="venue"
          label="Venue"
          error={fieldError("venue")}
          value={venue}
          onChange={(event) => setVenue(event.target.value)}
          required
        >
          <option value="" disabled>
            Choose a venue
          </option>
          {venues.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
          <option value={NEW_VENUE}>Somewhere else (enter the venue)</option>
        </SelectField>
      )}
      {venue === NEW_VENUE && (
        <Fieldset legend="The venue" className="rounded-lg border border-line p-4">
          <div className="grid gap-4">
            <TextField
              name="venueName"
              label="Venue name"
              error={fieldError("venueName")}
              maxLength={VENUE_NAME_MAX_LENGTH}
              autoComplete="off"
              required
            />
            <TextareaField
              name="venueAddress"
              label="Address"
              hint="Street address and town, as the event page should show them."
              error={fieldError("venueAddress")}
              maxLength={VENUE_ADDRESS_MAX_LENGTH}
              rows={2}
              required
            />
            <TextField
              type="url"
              name="venueMapUrl"
              label="Map link (optional)"
              hint="A Google Maps or Apple Maps link, starting with https://."
              error={fieldError("venueMapUrl")}
              maxLength={MAP_URL_MAX_LENGTH}
              inputMode="url"
              autoComplete="off"
            />
          </div>
        </Fieldset>
      )}
      <TextField
        name="price"
        label="Price (optional)"
        hint="As people should read it: $10, Free, or $15 at the door."
        error={fieldError("price")}
        maxLength={PRICE_MAX_LENGTH}
        autoComplete="off"
      />
      <TextareaField
        name="description"
        label="Description"
        hint="Who's playing, when doors open, and anything else people should know."
        error={fieldError("description")}
        maxLength={DESCRIPTION_MAX_LENGTH}
        rows={6}
        required
      />
      <TextField
        type="file"
        name="photo"
        label="Photo (optional)"
        hint={`A JPEG, PNG or WebP photo, up to ${MAX_PHOTO_BYTES / 1024 / 1024} MB, for the top of the event page.`}
        error={fieldError("photo")}
        accept={PHOTO_TYPES}
      />
      <TextField
        name="photoAlt"
        label="Photo description"
        hint="Needed with a photo, for people who can't see it. For example: The band on stage under warm lights."
        error={fieldError("photoAlt")}
        maxLength={PHOTO_ALT_MAX_LENGTH}
        autoComplete="off"
      />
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
              Thanks! &ldquo;{outcome.title}&rdquo; is waiting for an editor. Once it&rsquo;s
              published, it shows on the <Link href={EVENTS_PATH}>events calendar</Link>.
            </p>
          </SuccessBox>
        )}
      </div>
    </form>
  );
}
