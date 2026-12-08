"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import {
  CheckboxField,
  Fieldset,
  FormError,
  SuccessBox,
  TextareaField,
  TextField,
} from "@/components/ui/form-fields";
import {
  NOTE_MAX_LENGTH,
  TRAP_FIELD,
  type HelpOption,
  type VolunteerField,
  type VolunteerState,
  type VolunteerValues,
} from "@/lib/volunteer/signup-state";

// The Server Function arrives as a prop (from the page), so the form can be tested on its own.
type SignUpAction = (state: VolunteerState, formData: FormData) => Promise<VolunteerState>;

const EMPTY: VolunteerValues = { name: "", email: "", helpWith: [], note: "" };

/**
 * The volunteer sign-up form (backlog P-5), as in the approved concept: a name, an email address
 * and the ways the volunteer can help, which the page's Form block lists, plus a note. The site
 * emails it to the volunteer coordinator, who replies to the address given.
 */
export function VolunteerForm({
  action,
  helpWith,
}: {
  action: SignUpAction;
  /** The ways to help, as tick boxes: none when the Form block lists none. */
  helpWith: readonly HelpOption[];
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  // React empties the form after each submission, back to each field's default: what was sent
  // after a problem, an empty form once the sign-up has gone.
  const values = state.status === "error" ? state.values : EMPTY;
  // The message goes on the field it's about, as an alert so screen readers read it out. It's
  // hidden while the form sends again, so a repeated message is a new alert, read out again.
  const errorOn = (field: VolunteerField) =>
    !pending && state.status === "error" && state.field === field ? (
      <span role="alert">{state.message}</span>
    ) : undefined;

  return (
    <form action={formAction} noValidate className="relative">
      <TextField
        label="Your name"
        name="name"
        autoComplete="name"
        required
        defaultValue={values.name}
        error={errorOn("name")}
      />
      <TextField
        label="Your email address"
        name="email"
        type="email"
        autoComplete="email"
        required
        hint="The volunteer coordinator replies to this address."
        defaultValue={values.email}
        error={errorOn("email")}
        className="mt-4"
      />
      {helpWith.length > 0 && (
        <Fieldset legend="I can help with… (optional)" className="mt-4">
          {helpWith.map((option) => (
            <CheckboxField
              key={option.value}
              label={option.label}
              name="helpWith"
              value={option.value}
              defaultChecked={values.helpWith.includes(option.value)}
            />
          ))}
        </Fieldset>
      )}
      <TextareaField
        label="Anything else? (optional)"
        name="note"
        hint={`When you're free, other ways you'd like to help, or a question. Up to ${NOTE_MAX_LENGTH.toLocaleString("en-US")} characters.`}
        rows={4}
        defaultValue={values.note}
        error={errorOn("note")}
        className="mt-4"
      />
      {/* A field people never see or reach, which scripts fill in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
        <label>
          Leave this empty
          <input type="text" name={TRAP_FIELD} tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <Button type="submit" variant="dark" pending={pending} className="mt-5">
        {pending ? "Sending…" : "Sign me up"}
      </Button>
      {!pending && state.status === "error" && state.field === null && (
        <FormError className="mt-2">{state.message}</FormError>
      )}
      {/* Always in the page, so screen readers announce the message when it appears. Emptied while
          the form sends again, so the same message is announced again. */}
      <div role="status" className="mt-3 empty:mt-0">
        {!pending && state.status === "sent" && <SuccessBox>{state.message}</SuccessBox>}
      </div>
    </form>
  );
}
