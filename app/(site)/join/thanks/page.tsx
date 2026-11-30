import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { EmailFallback, MembershipCheck } from "@/components/join/membership-check";
import { PageHeader } from "@/components/layout/page-header";
import { getViewer } from "@/lib/members/viewer";
import { EVENTS_PATH } from "@/sanity/paths";

export const metadata: Metadata = {
  title: "Thank you · Ozark Blues Society",
  robots: { index: false },
};

// The thank-you page after paying on the Zeffy membership form (backlog M-4, decision 0007). Zeffy
// can't tell the site who paid, so the payment webhook (M-5) matches the payment to a member by
// email, usually within seconds. For a signed-in member this page checks their own profile every
// few seconds for about a minute and shows the membership once it's recorded; after that, and for
// visitors at once, it says the confirmation will come by email.
export default function JoinThanksPage() {
  return (
    <>
      <PageHeader title="Thank you" intro="Your membership keeps live blues going in the Ozarks." />
      <div className="mx-auto w-full max-w-site px-gutter pb-section">
        <div className="max-w-prose">
          <Suspense fallback={<p className="mt-6 text-lg text-muted">Loading…</p>}>
            <PaymentStatus />
          </Suspense>
          <p className="mt-8">
            <Link href={EVENTS_PATH}>See what&rsquo;s on</Link>
          </p>
        </div>
      </div>
    </>
  );
}

async function PaymentStatus() {
  let viewer;
  try {
    viewer = await getViewer();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Reading the member's profile for the thank-you page failed:", error);
    return (
      <div className="mt-6">
        <EmailFallback />
      </div>
    );
  }
  if (viewer.kind !== "member") {
    return (
      <div className="mt-6">
        <EmailFallback />
      </div>
    );
  }
  return (
    <MembershipCheck
      key={viewer.userId}
      memberId={viewer.userId}
      atLoad={{ level: viewer.level, expiresAt: viewer.expiresAt }}
    />
  );
}
