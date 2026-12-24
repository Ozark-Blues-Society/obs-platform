"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { FormError, SuccessBox } from "@/components/ui/form-fields";
import { EMAIL_CHANGE_PATH, type ConfirmEmailChangeState } from "@/lib/auth/email-change-state";

// The Server Function arrives as a prop (from page.tsx), so the form can be tested on its own.
type ConfirmEmailChangeAction = (
  state: ConfirmEmailChangeState,
  formData: FormData,
) => Promise<ConfirmEmailChangeState>;

type ConfirmEmailChangeFormProps = {
  action: ConfirmEmailChangeAction;
  /** The one-time token hash from the emailed link: empty when the link lost it. */
  tokenHash: string;
};

/** Both emails carry the same wording, so the page can't say which address this link was for. */
export function ConfirmEmailChangeForm({ action, tokenHash }: ConfirmEmailChangeFormProps) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  // Once the link is used, or turns out to be used up, the button stays where it is, so focus
  // doesn't jump to the page, but it's announced as unavailable and ignores presses: pressing it
  // again could only say the link was used. After a fault the link may still work: press again.
  const used =
    state.status === "confirmed-one" || state.status === "changed" || state.status === "expired";

  return (
    <form action={formAction} className="mt-8">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <p className="text-lg">
        You&rsquo;re changing the email address you sign in to your Ozark Blues Society account
        with. Use the button to confirm it.
      </p>
      <Button type="submit" variant="dark" pending={pending || used} className="mt-4 w-full">
        {pending ? "Confirming…" : used ? "Link used" : "Confirm the change"}
      </Button>
      {/* Always in the page, so screen readers announce the outcome when it appears. */}
      <div role="status" className="mt-4">
        {!pending && state.status === "confirmed-one" && (
          <SuccessBox>
            <p className="font-semibold">That&rsquo;s one of the two links.</p>
            <p className="mt-1">
              Now use the link in the other email, the one we sent to your other address. Your
              sign-in address changes once you have.
            </p>
          </SuccessBox>
        )}
        {!pending && state.status === "changed" && (
          <SuccessBox>
            <p className="font-semibold">Your sign-in address has changed.</p>
            <p className="mt-1 wrap-break-word">
              From now on, sign in with <strong>{state.email}</strong>. You&rsquo;re signed in with
              it here already.
            </p>
            <p className="mt-2">
              <Link href="/account">Go to My Account</Link>
            </p>
          </SuccessBox>
        )}
        {!pending && state.status === "expired" && (
          <div className="rounded-lg border border-danger bg-danger-soft p-4 text-sm text-ink">
            <p className="font-semibold">That link has expired or was already used.</p>
            <p className="mt-1">
              Each link works once, within an hour of asking for the change. If you&rsquo;ve already
              used both, your address has changed: sign in with the new one. If not, you can ask
              again.
            </p>
            <p className="mt-2">
              <Link href={EMAIL_CHANGE_PATH} className="focus-visible:outline-primary-dark">
                Change your sign-in email address
              </Link>
            </p>
          </div>
        )}
      </div>
      {!pending && state.status === "error" && (
        <FormError className="mt-4">{state.message}</FormError>
      )}
      <p className="mt-6 text-sm text-muted">
        Why the extra step? Some email services open the links in incoming email to check them for
        safety. Each link works only once, so waiting for your click means those checks can&rsquo;t
        use it up.
      </p>
    </form>
  );
}
