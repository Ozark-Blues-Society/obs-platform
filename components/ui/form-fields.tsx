// Form fields: each one is a labelled control with optional help text and an error message, wired
// up for screen readers (the label names the control; the help and the error describe it).
// Mark optional fields in the label, as the concept does: "Photo (optional)".
import { useId, type ComponentProps, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { ChevronIcon } from "./chevron-icon";

type FieldText = {
  label: ReactNode;
  /** Help under the control: what to enter, or what happens with it. */
  hint?: ReactNode;
  /** What's wrong with the value. The field is marked invalid while there is one. */
  error?: ReactNode;
};

const labelClasses = "block text-small font-semibold text-ink";
// 16px text, so phones don't zoom in on focus. Focus shows the outline from app/globals.css.
const controlClasses =
  "mt-1 block w-full rounded-lg border border-line-strong bg-deep px-3 py-2.5 text-base text-ink " +
  "placeholder:text-muted aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-60";
// A hint can show an example web address: one long word, which wraps instead of widening the page.
const hintClasses = "mt-1 text-xs wrap-break-word text-muted";
// A field's error and a whole form's (FormError) look alike. Messages can quote what someone wrote
// (a listing's title), so a long word or link wraps instead of widening the page.
const errorTextClasses = "text-small font-medium wrap-break-word text-danger";
const errorClasses = `mt-1 ${errorTextClasses}`;

/** The ids that tie a control to its label, help text and error message. */
function useFieldIds(
  id: string | undefined,
  { hint, error }: Pick<FieldText, "hint" | "error">,
  describedBy: string | undefined,
) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  return {
    controlId,
    hintId,
    errorId,
    control: {
      id: controlId,
      "aria-describedby": [describedBy, hintId, errorId].filter(Boolean).join(" ") || undefined,
      "aria-invalid": error ? true : undefined,
    },
  };
}

function HintAndError({
  ids,
  hint,
  error,
}: { ids: ReturnType<typeof useFieldIds> } & Pick<FieldText, "hint" | "error">) {
  return (
    <>
      {hint && (
        <p id={ids.hintId} className={hintClasses}>
          {hint}
        </p>
      )}
      {error && (
        <p id={ids.errorId} className={errorClasses}>
          {error}
        </p>
      )}
    </>
  );
}

type InputFieldProps = FieldText &
  Omit<ComponentProps<"input">, "type"> & {
    /** Any text-like type. Checkboxes use `<CheckboxField>`. */
    type?:
      | "text"
      | "email"
      | "password"
      | "tel"
      | "url"
      | "search"
      | "number"
      | "date"
      | "time"
      | "file";
  };

/** A one-line text input with its label. `className` goes on the wrapper. */
export function TextField({ label, hint, error, id, className, ...props }: InputFieldProps) {
  const ids = useFieldIds(id, { hint, error }, props["aria-describedby"]);
  return (
    <div className={className}>
      <label htmlFor={ids.controlId} className={labelClasses}>
        {label}
      </label>
      <input type="text" {...props} {...ids.control} className={controlClasses} />
      <HintAndError ids={ids} hint={hint} error={error} />
    </div>
  );
}

type TextareaFieldProps = FieldText & ComponentProps<"textarea">;

/** A multi-line text input with its label. `className` goes on the wrapper. */
export function TextareaField({ label, hint, error, id, className, ...props }: TextareaFieldProps) {
  const ids = useFieldIds(id, { hint, error }, props["aria-describedby"]);
  return (
    <div className={className}>
      <label htmlFor={ids.controlId} className={labelClasses}>
        {label}
      </label>
      <textarea rows={4} {...props} {...ids.control} className={controlClasses} />
      <HintAndError ids={ids} hint={hint} error={error} />
    </div>
  );
}

type SelectFieldProps = FieldText & ComponentProps<"select">;

/**
 * A drop-down list with its label; the `<option>`s are its children. The closed list has our own
 * arrow, because some browsers draw theirs on a gray of their own. In a contrast theme the browser
 * draws it all.
 */
export function SelectField({ label, hint, error, id, className, ...props }: SelectFieldProps) {
  const ids = useFieldIds(id, { hint, error }, props["aria-describedby"]);
  return (
    <div className={className}>
      <label htmlFor={ids.controlId} className={labelClasses}>
        {label}
      </label>
      <div className="relative">
        <select
          {...props}
          {...ids.control}
          className={cx(controlClasses, "peer appearance-none pr-9 forced-colors:appearance-auto")}
        />
        <ChevronIcon className="pointer-events-none absolute inset-y-0 right-3 my-auto size-3.5 peer-disabled:opacity-60 forced-colors:hidden" />
      </div>
      <HintAndError ids={ids} hint={hint} error={error} />
    </div>
  );
}

type CheckboxFieldProps = FieldText & Omit<ComponentProps<"input">, "type">;

/** A checkbox with its label beside it. Put related ones in a `<Fieldset>`. */
export function CheckboxField({ label, hint, error, id, className, ...props }: CheckboxFieldProps) {
  const ids = useFieldIds(id, { hint, error }, props["aria-describedby"]);
  return (
    <div className={cx("flex gap-2", className)}>
      <input
        {...props}
        {...ids.control}
        type="checkbox"
        className="mt-0.5 size-4 flex-none disabled:cursor-not-allowed"
      />
      <div>
        <label htmlFor={ids.controlId} className="text-sm text-ink">
          {label}
        </label>
        <HintAndError ids={ids} hint={hint} error={error} />
      </div>
    </div>
  );
}

type FieldsetProps = Omit<FieldText, "label"> & {
  /** The question the fields answer, for example "I can help with…". */
  legend: ReactNode;
  children: ReactNode;
  className?: string;
  /** The id of text about the whole group that comes before its fields. A `hint` comes after them. */
  "aria-describedby"?: string;
};

/** Groups related checkboxes or fields under one label (a `<legend>`). */
export function Fieldset({
  legend,
  hint,
  error,
  children,
  className,
  "aria-describedby": describedBy,
}: FieldsetProps) {
  const ids = useFieldIds(undefined, { hint, error }, describedBy);
  return (
    <fieldset
      aria-describedby={ids.control["aria-describedby"]}
      className={cx("min-w-0", className)}
    >
      <legend className={labelClasses}>{legend}</legend>
      {/* grid-cols-1: without it, the column grows to fit the longest word in the group. */}
      <div className="mt-2 grid grid-cols-1 gap-1.5">{children}</div>
      <HintAndError ids={ids} hint={hint} error={error} />
    </fieldset>
  );
}

type MessageProps = { children: ReactNode; className?: string };

/**
 * A problem with the whole form rather than one field, such as a save that failed. It's an alert,
 * so screen readers read it out when it appears.
 */
export function FormError({ children, className }: MessageProps) {
  return (
    <p role="alert" className={cx(errorTextClasses, className)}>
      {children}
    </p>
  );
}

/**
 * Says the form did what was asked ("Check your email."). Show it inside an element with
 * `role="status"` that's always in the page, so screen readers announce it when it appears.
 */
export function SuccessBox({ children, className }: MessageProps) {
  return (
    <div
      className={cx(
        "rounded-lg border border-success bg-success-soft p-4 text-sm wrap-break-word text-ink",
        className,
      )}
    >
      {children}
    </div>
  );
}
