import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/user";
import { submitGig } from "@/lib/gigs/gig-actions";
import { GIG_MESSAGES, PENDING_GIGS_MAX, type VenueChoice } from "@/lib/gigs/gig-state";
import { waitingCount } from "@/lib/gigs/my-gigs-state";
import { getGigSubmitter, gigAccess, type GigSubmitter } from "@/lib/gigs/submitter";
import { ACCOUNT_PATH, JOIN_PATH, NEW_GIG_PATH } from "@/lib/site/navigation";
import { formatSocietyDate } from "@/lib/society-time";
import {
  gigSubmissionsOpen,
  listMemberGigs,
  listVenueChoices,
} from "@/sanity/content/gig-submissions";
import { GigForm } from "./gig-form";

export const metadata: Metadata = {
  title: "Submit a gig · Ozark Blues Society",
};

// Band, Business and Sponsor members send their gigs to the events calendar (decision 0003,
// backlog N-1). Each one becomes a draft that an editor reviews and publishes. Members-only, like
// all of /account (the proxy sends visitors to sign in). This page checks the membership and how
// many of the member's gigs are waiting for an editor (N-3), and so does the Server Function
// (lib/gigs/gig-actions.ts). The heading and intro are the static shell;
// the rest needs the member, so it streams in at request time.
export default function NewGigPage() {
  return (
    <>
      <PageHeader
        title="Submit a gig"
        intro="Playing a show? Send it to the Society's events calendar. An editor checks each gig before it goes on the calendar."
      />
      <div className="mx-auto w-full max-w-site px-gutter pb-12 sm:pb-16">
        <div className="max-w-2xl">
          <p className="mt-8">
            <Link href={ACCOUNT_PATH} className="text-sm">
              Back to My Account
            </Link>
          </p>
          <Suspense fallback={<p className="mt-8 text-muted">Loading the form…</p>}>
            <NewGig />
          </Suspense>
        </div>
      </div>
    </>
  );
}

function Unavailable() {
  return (
    <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
      The form can&rsquo;t be shown right now. Please try again in a few minutes.
    </p>
  );
}

async function NewGig() {
  const user = await requireUser(NEW_GIG_PATH);
  if (!gigSubmissionsOpen) return <p className="mt-8">{GIG_MESSAGES.closed}</p>;

  let submitter: GigSubmitter;
  try {
    submitter = await getGigSubmitter(user.id);
  } catch (error) {
    console.error("Loading the member for a new gig failed:", error);
    return <Unavailable />;
  }

  const access = gigAccess(submitter, new Date());
  if (!access.allowed) {
    return (
      <div className="mt-8">
        {access.reason === "renew" && submitter.expiresAt ? (
          <p>
            Your membership ended on {formatSocietyDate(submitter.expiresAt)}. Renew it to post your
            gigs: posting is open to Band, Business and Sponsor members whose membership is current.
          </p>
        ) : access.reason === "level" ? (
          <p>
            Posting gigs on the events calendar is a benefit of Band, Business and Sponsor
            memberships. Your membership is at the Individual level.
          </p>
        ) : (
          <p>
            Posting gigs on the events calendar is a benefit of Band, Business and Sponsor
            memberships. Join the Society at one of those levels to post your gigs.
          </p>
        )}
        <p className="mt-6">
          <ButtonLink href={JOIN_PATH}>
            {access.reason === "renew"
              ? "Renew your membership"
              : access.reason === "level"
                ? "See the membership levels"
                : "Join the Society"}
          </ButtonLink>
        </p>
      </div>
    );
  }

  if (!submitter.name) {
    return (
      <p className="mt-8">
        {GIG_MESSAGES.nameMissing} <Link href={ACCOUNT_PATH}>Go to My Account</Link>
      </p>
    );
  }

  let venues: VenueChoice[];
  let waiting: number;
  try {
    const [choices, gigs] = await Promise.all([listVenueChoices(), listMemberGigs(user.id)]);
    venues = choices;
    waiting = waitingCount(gigs, null);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the venues and the member's gigs for a new gig failed:", error);
    return <Unavailable />;
  }

  // The most gigs a member may have waiting (decision 0003): the Server Function checks it too.
  if (waiting >= PENDING_GIGS_MAX) {
    return (
      <p className="mt-8">
        {GIG_MESSAGES.pendingFull} <Link href={ACCOUNT_PATH}>See your gigs on My Account</Link>
      </p>
    );
  }

  return <GigForm submit={submitGig} venues={venues} />;
}
