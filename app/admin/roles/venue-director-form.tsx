"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { FormError, SelectField, SuccessBox, TextField } from "@/components/ui/form-fields";
import {
  VENUE_DIRECTOR_MESSAGES,
  type AddVenueDirectorField,
  type AddVenueDirectorState,
} from "@/lib/admin/venue-directors-state";
import type { VenueChoice } from "@/lib/gigs/gig-state";

// The Server Function arrives as a prop (from page.tsx), so the form can be tested on its own.
type AddVenueDirectorAction = (
  state: AddVenueDirectorState,
  formData: FormData,
) => Promise<AddVenueDirectorState>;

/** Links a member to a venue: their account's email address, and a venue from the published ones. */
export function VenueDirectorForm({
  venues,
  action,
}: {
  venues: VenueChoice[];
  action: AddVenueDirectorAction;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  const message = state.status === "error" ? state.message : undefined;
  // Messages are hidden while the form sends again, so a repeated one is a new alert, which
  // screen readers read out again.
  const errorOn = (field: AddVenueDirectorField | null) =>
    !pending && state.status === "error" && state.field === field;
  // A field's message, as an alert so screen readers read it out.
  const fieldError = <span role="alert">{message}</span>;
  // The venue sent, if it's still on the list: one that has just been unpublished isn't.
  const sentVenue =
    state.status === "error" && venues.some((venue) => venue.id === state.venue) ? state.venue : "";

  return (
    <form action={formAction} noValidate className="mt-6 max-w-md">
      <TextField
        label="Email address"
        name="email"
        type="email"
        autoComplete="off"
        spellCheck={false}
        required
        hint={VENUE_DIRECTOR_MESSAGES.emailHint}
        defaultValue={state.status === "error" ? state.email : ""}
        error={errorOn("email") && fieldError}
      />
      {/* React resets the form after each submission, back to each field's default. A select's
          default is set only when it mounts, so the key mounts it afresh with the venue sent. */}
      <SelectField
        key={sentVenue}
        label="Venue"
        name="venue"
        required
        hint={VENUE_DIRECTOR_MESSAGES.venueHint}
        defaultValue={sentVenue}
        error={errorOn("venue") && fieldError}
        className="mt-4"
      >
        <option value="">Choose a venue</option>
        {venues.map((venue) => (
          <option key={venue.id} value={venue.id}>
            {venue.name}
          </option>
        ))}
      </SelectField>
      <Button type="submit" variant="dark" pending={pending} className="mt-4 w-full">
        {pending ? "Adding the director…" : "Add director"}
      </Button>
      {errorOn(null) && <FormError className="mt-2">{message}</FormError>}
      {/* Always in the page, so screen readers announce the message when it appears. */}
      <div role="status" className="mt-4">
        {!pending && state.status === "added" && <SuccessBox>{state.message}</SuccessBox>}
      </div>
    </form>
  );
}
