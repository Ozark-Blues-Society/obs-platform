"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import {
  Fieldset,
  FormError,
  SelectField,
  SuccessBox,
  TextField,
} from "@/components/ui/form-fields";
import {
  OFFLINE_KINDS,
  PAYMENT_KIND_LABELS,
  levelWithDues,
  type RecordPaymentField,
  type RecordPaymentState,
} from "@/lib/admin/member-payments-state";
import { MEMBERSHIP_LEVELS, type MembershipLevel } from "@/sanity/schemas/options";

// The Server Function arrives as a prop (from page.tsx), so the form can be tested on its own.
type RecordPaymentAction = (
  state: RecordPaymentState,
  formData: FormData,
) => Promise<RecordPaymentState>;

/**
 * Records a check or cash payment for the member (backlog A-1). The amount is the level's yearly
 * dues, shown with each level. `requestId` is new on every page load, and each answer brings the
 * next one, so a form sent twice records one payment.
 */
export function RecordPaymentForm({
  action,
  profileId,
  requestId,
  defaultLevel,
  paidOnRange,
}: {
  action: RecordPaymentAction;
  profileId: string;
  requestId: string;
  /** The member's level, or the first one for someone who has never paid. */
  defaultLevel: MembershipLevel;
  /** The days a payment can be dated (YYYY-MM-DD): max is today on the Society's calendar. */
  paidOnRange: { min: string; max: string };
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  const message = state.status === "error" ? state.message : undefined;
  // Messages are hidden while the form sends again, so a repeated one is a new alert, which
  // screen readers read out again.
  const errorOn = (field: RecordPaymentField | null) =>
    !pending && state.status === "error" && state.field === field;
  // A field's message, as an alert so screen readers read it out.
  const fieldError = (field: RecordPaymentField) =>
    errorOn(field) && <span role="alert">{message}</span>;

  // React resets the form after each submission, back to each field's default, so a refused form
  // shows what was sent as the defaults. The keys mount the fields afresh with them: a select's or
  // a radio button's default is read only when it mounts.
  const sent = state.status === "error" ? state.values : null;
  const kind = sent?.kind ?? "";
  const level = sent ? sent.level : defaultLevel;
  const paidOn = sent ? sent.paidOn : paidOnRange.max;

  return (
    <form action={formAction} noValidate className="mt-4 max-w-md">
      <input type="hidden" name="profileId" value={profileId} />
      <input
        type="hidden"
        name="requestId"
        value={state.status === "idle" ? requestId : state.requestId}
      />
      <Fieldset key={`kind ${kind}`} legend="Paid by" error={fieldError("kind")}>
        {OFFLINE_KINDS.map((each) => (
          <label key={each} className="flex items-center gap-2">
            <input
              type="radio"
              name="kind"
              value={each}
              defaultChecked={kind === each}
              required
              className="size-4 accent-primary"
            />
            {PAYMENT_KIND_LABELS[each]}
          </label>
        ))}
      </Fieldset>
      <SelectField
        key={`level ${level}`}
        label="Level it pays for"
        name="level"
        required
        defaultValue={level}
        hint="It's recorded at the level's yearly dues."
        error={fieldError("level")}
        className="mt-4"
      >
        {MEMBERSHIP_LEVELS.map(({ value }) => (
          <option key={value} value={value}>
            {levelWithDues(value)}
          </option>
        ))}
      </SelectField>
      <TextField
        key={`paidOn ${paidOn}`}
        type="date"
        label="Day it was paid"
        name="paidOn"
        required
        defaultValue={paidOn}
        min={paidOnRange.min}
        max={paidOnRange.max}
        hint="Up to a year ago."
        error={fieldError("paidOn")}
        className="mt-4"
      />
      <Button type="submit" variant="dark" pending={pending} className="mt-4 w-full">
        {pending ? "Recording the payment…" : "Record payment"}
      </Button>
      {errorOn(null) && <FormError className="mt-2">{message}</FormError>}
      {/* Always in the page, so screen readers announce the message when it appears. */}
      <div role="status" className="mt-4">
        {!pending && state.status === "recorded" && <SuccessBox>{state.message}</SuccessBox>}
      </div>
    </form>
  );
}
