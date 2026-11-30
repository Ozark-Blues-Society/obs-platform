"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { SuccessBox, TextField } from "@/components/ui/form-fields";
import {
  EMAIL_CHANGE_MESSAGES,
  SIGN_IN_AGAIN_PATH,
  type EmailChangeState,
} from "@/lib/auth/email-change-state";

/**
 * Shown instead of the form, or after it, when the member last signed in on this device too long
 * ago (RECENT_SIGN_IN_MINUTES): a password sign-in brings them back here.
 */
export function SignInAgain() {
  return (
    <div className="rounded-lg border border-danger bg-danger-soft p-4 text-sm text-ink">
      <p>{EMAIL_CHANGE_MESSAGES.signInAgain}</p>
      <p className="mt-2">
        <Link href={SIGN_IN_AGAIN_PATH} className="focus-visible:outline-primary-dark">
          Sign in again
        </Link>
      </p>
    </div>
  );
}

// The Server Function arrives as a prop (from page.tsx), so the form can be tested on its own.
type RequestEmailChange = (
  state: EmailChangeState,
  formData: FormData,
) => Promise<EmailChangeState>;

type ChangeEmailFormProps = {
  action: RequestEmailChange;
  /** The address the member signs in with now. */
  current: string;
};

export function ChangeEmailForm({ action, current }: ChangeEmailFormProps) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  // The message goes on the field, as an alert so screen readers read it out. It's hidden while
  // the form sends again, so a repeated message is a new alert, read out again.
  const error =
    !pending && state.status === "error" ? <span role="alert">{state.message}</span> : undefined;

  return (
    <form action={formAction} noValidate className="mt-6">
      <p className="wrap-break-word">
        You sign in with <strong>{current}</strong>.
      </p>
      <TextField
        label="New email address"
        name="email"
        type="email"
        autoComplete="email"
        required
        // React empties the form after each answer: keep what was typed when it needs fixing.
        defaultValue={state.status === "error" ? state.email : ""}
        hint={EMAIL_CHANGE_MESSAGES.hint}
        error={error}
        className="mt-4"
      />
      <Button type="submit" variant="dark" pending={pending} className="mt-4 w-full">
        {pending ? "Sending…" : "Send the confirmation links"}
      </Button>
      {/* Always in the page, so screen readers announce the message when it appears. Emptied
          while the form sends again, so the same message is announced again. */}
      <div role="status" className="mt-4">
        {!pending && state.status === "sent" && (
          <SuccessBox>
            <p className="font-semibold">Check both inboxes.</p>
            <p className="mt-1 wrap-break-word">
              We&rsquo;ve emailed a confirmation link to <strong>{state.current}</strong> and
              another to <strong>{state.email}</strong>. Use both within an hour. Until then, keep
              signing in with {state.current}.
            </p>
          </SuccessBox>
        )}
        {!pending && state.status === "sign-in-again" && <SignInAgain />}
      </div>
    </form>
  );
}
