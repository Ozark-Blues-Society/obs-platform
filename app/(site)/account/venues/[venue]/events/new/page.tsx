import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/user";
import { submitVenueEvent } from "@/lib/gigs/gig-actions";
import { PENDING_VENUE_EVENTS_MAX, VENUE_EVENT_MESSAGES } from "@/lib/gigs/gig-state";
import { waitingCount } from "@/lib/gigs/my-gigs-state";
import {
  getGigSubmitter,
  venueEventAccess,
  type GigSubmitter,
  type VenueEventAccess,
} from "@/lib/gigs/submitter";
import {
  ACCOUNT_PATH,
  CONTACT_PATH,
  JOIN_PATH,
  NEW_GIG_PATH,
  newVenueEventPath,
} from "@/lib/site/navigation";
import { gigSubmissionsOpen, listMemberGigs } from "@/sanity/content/gig-submissions";
import { GigForm } from "../../../../gigs/new/gig-form";

export const metadata: Metadata = {
  title: "Add an event · Ozark Blues Society",
};

type Props = PageProps<"/account/venues/[venue]/events/new">;

// A venue's director sends its events to the events calendar (decision 0030, backlog V-4), with the
// form members send gigs with and the venue filled in. Each one becomes a draft that an editor
// reviews and publishes. The address names the venue by its Sanity ID, which My Account's Your
// venue card links to. Members-only, like all of /account (the proxy sends visitors to sign in).
// This page checks that the member directs that venue right now, and how many of their events there
// wait for an editor, and so does the Server Function (lib/gigs/gig-actions.ts). The heading and
// intro are the static shell; the rest needs the member, so it streams in at request time.
export default function NewVenueEventPage({ params }: Props) {
  return (
    <>
      <PageHeader
        title="Add an event"
        intro="Send your venue's event to the Society's events calendar. An editor checks each one before it goes on the calendar."
      />
      <div className="mx-auto w-full max-w-site px-gutter pb-12 sm:pb-16">
        <div className="max-w-2xl">
          <p className="mt-8">
            <Link href={ACCOUNT_PATH} className="text-sm">
              Back to My Account
            </Link>
          </p>
          <Suspense fallback={<p className="mt-8 text-muted">Loading the form…</p>}>
            <NewVenueEvent params={params} />
          </Suspense>
        </div>
      </div>
    </>
  );
}

async function NewVenueEvent({ params }: Pick<Props, "params">) {
  const { venue: venueId } = await params;
  const user = await requireUser(newVenueEventPath(venueId));
  if (!gigSubmissionsOpen) return <p className="mt-8">{VENUE_EVENT_MESSAGES.closed}</p>;

  let submitter: GigSubmitter;
  let access: VenueEventAccess;
  let waiting: number;
  try {
    submitter = await getGigSubmitter(user.id);
    access = await venueEventAccess(submitter, venueId, new Date());
    waiting = access.allowed ? waitingCount(await listMemberGigs(user.id), access.venue.id) : 0;
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the venue for a new event failed:", error);
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        The form can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }

  if (!access.allowed) return <NoForm reason={access.reason} />;

  if (!submitter.name) {
    return (
      <p className="mt-8">
        {VENUE_EVENT_MESSAGES.nameMissing} <Link href={ACCOUNT_PATH}>Go to My Account</Link>
      </p>
    );
  }

  // The most events they may have waiting at the venue: the Server Function checks it too.
  if (waiting >= PENDING_VENUE_EVENTS_MAX) {
    return (
      <p className="mt-8">
        {VENUE_EVENT_MESSAGES.pendingFull}{" "}
        <Link href={ACCOUNT_PATH}>See your events on My Account</Link>
      </p>
    );
  }

  return (
    <>
      <p className="mt-6">
        For a show somewhere else, <Link href={NEW_GIG_PATH}>submit a gig</Link> instead.
      </p>
      <GigForm submit={submitVenueEvent} venue={access.venue} />
    </>
  );
}

/** Why there's no form, and what to do about it. */
function NoForm({ reason }: { reason: Extract<VenueEventAccess, { allowed: false }>["reason"] }) {
  if (reason === "not-director") {
    return (
      <p className="mt-8">
        {VENUE_EVENT_MESSAGES.notDirector} <Link href={CONTACT_PATH}>Contact the Society</Link>
      </p>
    );
  }
  return (
    <div className="mt-8">
      <p>{reason === "renew" ? VENUE_EVENT_MESSAGES.renew : VENUE_EVENT_MESSAGES.level}</p>
      <p className="mt-6">
        <ButtonLink href={JOIN_PATH}>
          {reason === "renew" ? "Renew your membership" : "See the membership levels"}
        </ButtonLink>
      </p>
    </div>
  );
}
