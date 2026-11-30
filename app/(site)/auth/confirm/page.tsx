import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { confirmEmailChange, confirmSignIn } from "@/lib/auth/actions";
import { safeNextPath } from "@/lib/auth/next-path";
import { ConfirmEmailChangeForm } from "./confirm-email-change-form";
import { FinishSignInForm } from "./finish-sign-in-form";

const SIGN_IN_TITLE = "Finish signing in";
const EMAIL_CHANGE_TITLE = "Confirm your new sign-in address";

/** The link's type: a change of sign-in address (op-0vy.31), or else a sign-in link. */
const isEmailChange = (type: string | string[] | undefined) => type === "email_change";

export async function generateMetadata({
  searchParams,
}: PageProps<"/auth/confirm">): Promise<Metadata> {
  const { type } = await searchParams;
  return {
    title: `${isEmailChange(type) ? EMAIL_CHANGE_TITLE : SIGN_IN_TITLE} · Ozark Blues Society`,
  };
}

// Two emails link here with a one-time token hash: the sign-in email
// (supabase/templates/magic-link.html, type=email) and the two emails that confirm a change of
// sign-in address (supabase/templates/email-change.html, type=email_change). Opening this page
// doesn't use the token up; pressing its button does (confirmSignIn, confirmEmailChange). Some mail
// systems open the links in incoming email to scan them before the member sees them (Microsoft
// Defender Safe Links, for example). They only load the page, so the link still works when the
// member opens it. Never submit the form from a script: scanners that run scripts would use the
// link up again. The heading depends on the link, so it streams in with the form.
export default function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  return (
    <Suspense
      fallback={
        <ConfirmLayout title="One moment…">
          <p className="mt-8 text-muted">Loading…</p>
        </ConfirmLayout>
      }
    >
      <ConfirmContent searchParams={searchParams} />
    </Suspense>
  );
}

function ConfirmLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="mx-auto w-full max-w-site px-gutter pb-12 sm:pb-16">
        <div className="max-w-md">{children}</div>
      </div>
    </>
  );
}

async function ConfirmContent({ searchParams }: Pick<PageProps<"/auth/confirm">, "searchParams">) {
  const { token_hash: tokenHash, type, next } = await searchParams;
  const hasToken = typeof tokenHash === "string" && tokenHash !== "";

  if (isEmailChange(type)) {
    return (
      <ConfirmLayout title={EMAIL_CHANGE_TITLE}>
        {/* A link that lost its token on the way says so as soon as the button is pressed. */}
        <ConfirmEmailChangeForm action={confirmEmailChange} tokenHash={hasToken ? tokenHash : ""} />
      </ConfirmLayout>
    );
  }

  if (!hasToken || type !== "email") {
    // Not a sign-in link, or one that lost part of its address on the way.
    redirect("/sign-in?error=link-expired");
  }
  return (
    <ConfirmLayout title={SIGN_IN_TITLE}>
      <FinishSignInForm action={confirmSignIn} tokenHash={tokenHash} next={safeNextPath(next)} />
    </ConfirmLayout>
  );
}
