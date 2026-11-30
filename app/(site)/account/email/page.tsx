import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { requestEmailChange } from "@/lib/auth/actions";
import { EMAIL_CHANGE_PATH, RECENT_SIGN_IN_MINUTES } from "@/lib/auth/email-change-state";
import { getSignInEmail, hasRecentSignIn, requireUser } from "@/lib/auth/user";
import { ChangeEmailForm, SignInAgain } from "./change-email-form";

export const metadata: Metadata = {
  title: "Your sign-in email address · Ozark Blues Society",
};

// Changing the sign-in address (op-0vy.31). Members-only, like all of /account (the proxy sends
// visitors to sign in). The heading and the explanation are part of the static shell; the form
// needs the member's address, so it streams in at request time.
export default function EmailPage() {
  return (
    <>
      <PageHeader
        title="Change your sign-in email address"
        intro="The address you sign in with is also the one the Society's emails go to."
      />
      <div className="mx-auto w-full max-w-site px-gutter pb-12 sm:pb-16">
        <div className="max-w-md">
          <p className="mt-8">
            <Link href="/account" className="text-sm">
              Back to My Account
            </Link>
          </p>
          <Suspense fallback={<p className="mt-8 text-muted">Loading the form…</p>}>
            <EmailForm />
          </Suspense>
          <section aria-labelledby="how-heading" className="mt-10">
            <h2 id="how-heading" className="text-h3">
              How the change works
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                You need to have signed in on this device in the last {RECENT_SIGN_IN_MINUTES}{" "}
                minutes. If it&rsquo;s been longer, we ask you to sign in again first.
              </li>
              <li>
                We email a confirmation link to the address you sign in with now, and another to the
                new address.
              </li>
              <li>
                Use both links within an hour of asking. Your sign-in address changes once
                you&rsquo;ve used both.
              </li>
              <li>Until then, keep signing in with your current address.</li>
              <li>
                If you can no longer get email at your current address, ask the Society to change it
                for you.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

async function EmailForm() {
  const user = await requireUser(EMAIL_CHANGE_PATH);
  // requestEmailChange checks this again: the form may stay open past the limit.
  if (!(await hasRecentSignIn())) {
    return (
      <div className="mt-6">
        <SignInAgain />
      </div>
    );
  }
  const current = await getSignInEmail(user);
  return <ChangeEmailForm action={requestEmailChange} current={current} />;
}
