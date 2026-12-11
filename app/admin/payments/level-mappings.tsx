"use client";

import { useActionState, useId } from "react";
import { Button } from "@/components/ui/button";
import { FormError, SelectField, SuccessBox, TextField } from "@/components/ui/form-fields";
import type {
  AddMappingState,
  LevelMapping,
  MappingField,
  ReviewState,
} from "@/lib/zeffy/review-state";
import { MEMBERSHIP_LEVELS } from "@/sanity/schemas/options";

// The Server Functions arrive as props (from page.tsx), so the editor can be tested on its own.
type AddAction = (state: AddMappingState, formData: FormData) => Promise<AddMappingState>;
type UpdateAction = (state: ReviewState, formData: FormData) => Promise<ReviewState>;

const levelOptions = MEMBERSHIP_LEVELS.map((level) => (
  <option key={level.value} value={level.value}>
    {level.title}
  </option>
));

/** The level mapping editor, for administrators: change or remove a mapped rate, or add one. */
export function LevelMappings({
  mappings,
  add,
  update,
}: {
  mappings: LevelMapping[];
  add: AddAction;
  update: UpdateAction;
}) {
  return (
    <section aria-labelledby="level-mapping" className="mt-12">
      <h2 id="level-mapping">Level mapping</h2>
      <p className="mt-2 text-muted">
        Which membership level each rate of the Zeffy membership forms buys. A payment for a rate
        that isn&rsquo;t here goes to the review list above. A change applies to the next payments,
        not to those applied before.
      </p>
      <MappingList mappings={mappings} action={update} />
      <AddMappingForm action={add} />
    </section>
  );
}

/** The mapped rates. One action state for every row, so the outcome stays after a removal. */
function MappingList({ mappings, action }: { mappings: LevelMapping[]; action: UpdateAction }) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  return (
    <div className="mt-4">
      {/* Always in the page, so screen readers announce the message when it appears. */}
      <div role="status">
        {!pending && state.status === "done" && (
          <SuccessBox className="mb-4">{state.message}</SuccessBox>
        )}
      </div>
      {!pending && state.status === "error" && (
        <FormError className="mb-4">{state.message}</FormError>
      )}
      {mappings.length === 0 ? (
        <p>No rates are mapped yet, so every membership payment goes to the review list.</p>
      ) : (
        <ul
          aria-label="Mapped rates"
          className="divide-y divide-line rounded-card border border-line bg-surface"
        >
          {mappings.map((mapping) => (
            <MappingRow
              // The level too, so a changed row mounts afresh with its new level selected.
              key={`${mapping.campaignId} ${mapping.rateId} ${mapping.level}`}
              mapping={mapping}
              formAction={formAction}
              pending={pending}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function MappingRow({
  mapping,
  formAction,
  pending,
}: {
  mapping: LevelMapping;
  formAction: (formData: FormData) => void;
  pending: boolean;
}) {
  const rateId = `${useId()}-rate`;
  return (
    <li className="px-4 py-3">
      <form action={formAction}>
        <input type="hidden" name="campaignId" value={mapping.campaignId} />
        <input type="hidden" name="rateId" value={mapping.rateId} />
        <p id={rateId} className="text-small break-all">
          <span className="font-semibold">Rate {mapping.rateId}</span>{" "}
          <span className="text-muted">of campaign {mapping.campaignId}</span>
        </p>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <SelectField
            label="Level"
            name="level"
            defaultValue={mapping.level}
            aria-describedby={rateId}
            className="w-44"
          >
            {levelOptions}
          </SelectField>
          <Button
            type="submit"
            name="intent"
            value="change"
            variant="dark"
            size="sm"
            pending={pending}
            aria-describedby={rateId}
          >
            Save level
          </Button>
          <Button
            type="submit"
            name="intent"
            value="remove"
            variant="reject"
            size="sm"
            pending={pending}
            aria-describedby={rateId}
          >
            Remove
          </Button>
        </div>
      </form>
    </li>
  );
}

const BLANK = { campaignId: "", rateId: "", level: "" };

function AddMappingForm({ action }: { action: AddAction }) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  const message = state.status === "error" ? state.message : undefined;
  const values = state.status === "error" ? state.values : BLANK;
  // Messages are hidden while the form sends again, so a repeated one is a new alert.
  const errorOn = (field: MappingField | null) =>
    !pending && state.status === "error" && state.field === field;
  const fieldError = <span role="alert">{message}</span>;

  return (
    <form action={formAction} noValidate className="mt-8 max-w-md">
      <h3 className="text-lg">Add a rate</h3>
      <p className="mt-1 text-small text-muted">
        A new rate is usually added from its first payment, in the list above. To add one before
        then, copy its campaign and rate ids from Zeffy.
      </p>
      <TextField
        label="Campaign id"
        name="campaignId"
        autoComplete="off"
        spellCheck={false}
        required
        defaultValue={values.campaignId}
        error={errorOn("campaignId") && fieldError}
        className="mt-3"
      />
      <TextField
        label="Rate id"
        name="rateId"
        autoComplete="off"
        spellCheck={false}
        required
        defaultValue={values.rateId}
        error={errorOn("rateId") && fieldError}
        className="mt-4"
      />
      {/* React resets the form after each submission, back to each field's default. A select's
          default is set only when it mounts, so the key mounts it afresh with the level sent. */}
      <SelectField
        key={values.level}
        label="Level"
        name="level"
        required
        defaultValue={values.level}
        error={errorOn("level") && fieldError}
        className="mt-4"
      >
        <option value="">Choose a level</option>
        {levelOptions}
      </SelectField>
      <Button type="submit" variant="dark" pending={pending} className="mt-4">
        {pending ? "Adding the rate…" : "Add rate"}
      </Button>
      {errorOn(null) && <FormError className="mt-2">{message}</FormError>}
      <div role="status" className="mt-4">
        {!pending && state.status === "added" && <SuccessBox>{state.message}</SuccessBox>}
      </div>
    </form>
  );
}
