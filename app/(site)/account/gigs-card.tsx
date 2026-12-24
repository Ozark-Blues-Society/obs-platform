import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import { GIG_MESSAGES, PENDING_GIGS_MAX, PENDING_VENUE_EVENTS_MAX } from "@/lib/gigs/gig-state";
import {
  GIG_STATUS_TONES,
  gigStatusLabel,
  gigsToList,
  waitingCount,
  type MyGig,
} from "@/lib/gigs/my-gigs-state";
import { submitsGigs } from "@/lib/members/access";
import type { MembershipStanding } from "@/lib/members/membership";
import { NEW_GIG_PATH } from "@/lib/site/navigation";
import { formatSocietyDate } from "@/lib/society-time";

/** Whether the member may post gigs: an active membership at the Band, Business or Sponsor level. */
export function postsGigs(membership: MembershipStanding): boolean {
  return membership.kind === "active" && submitsGigs(membership.level);
}

/** What the card says when the member's gigs can't be read from Sanity right now. */
export const GIGS_CANT_SHOW =
  "Your gigs can't be shown right now. Please try again in a few minutes.";

/**
 * My gigs on My Account (decision 0003, backlogs N-1 and N-3): the gigs the member sent and where
 * each one stands (waiting for an editor, published or declined), with the way in to "Submit a
 * gig" for members whose membership is active at the Band, Business or Sponsor level. Anyone else
 * sees the card only for gigs they sent before (when their membership has ended, say), and never
 * the way in: Individual members don't get the form. The form's page and its Server Function check
 * the membership again. `gigs` is null when Sanity couldn't be asked. The events a venue's director
 * sends (backlog V-4) are listed too, and don't count towards the member's own gigs waiting.
 */
export function GigsCard({
  membership,
  gigs,
  now,
}: {
  membership: MembershipStanding;
  gigs: readonly MyGig[] | null;
  now: Date;
}) {
  const canSubmit = postsGigs(membership);
  const listed = gigs ? gigsToList(gigs, now) : [];
  if (!canSubmit && listed.length === 0) return null;
  const full = gigs !== null && waitingCount(gigs, null) >= PENDING_GIGS_MAX;
  const directs = listed.some((gig) => gig.directorOf !== null);

  return (
    <Card as="section" aria-labelledby="gigs-heading" className="mt-8 p-5.5">
      <p className="text-eyebrow text-accent-dark uppercase">Events calendar</p>
      <h2 id="gigs-heading" className="mt-1.5 text-h3">
        My gigs
      </h2>
      {canSubmit && (
        <p className="mt-3">
          Playing a show? Send it to the Society&rsquo;s events calendar. An editor checks each gig
          before it goes on the calendar.
        </p>
      )}
      {gigs === null ? (
        <p role="alert" className="mt-3">
          {GIGS_CANT_SHOW}
        </p>
      ) : listed.length === 0 ? (
        <p className="mt-3">
          {gigs.length === 0 ? (
            <>You haven&rsquo;t sent any gigs yet.</>
          ) : (
            "None of your gigs are coming up."
          )}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {listed.map((gig) => (
            <Gig key={gig.id} gig={gig} />
          ))}
        </ul>
      )}
      {canSubmit ? (
        full ? (
          <p className="mt-4">{GIG_MESSAGES.pendingFull}</p>
        ) : (
          <p className="mt-4">
            <ButtonLink href={NEW_GIG_PATH} variant="dark" size="sm">
              Submit a gig
            </ButtonLink>
          </p>
        )
      ) : (
        <p className="mt-4">
          Posting gigs is a benefit of Band, Business and Sponsor memberships while they&rsquo;re
          current.
        </p>
      )}
      <p className="mt-4 border-t border-line pt-4 text-sm text-muted">
        Up to {PENDING_GIGS_MAX} of your gigs can wait for an editor at one time
        {directs && (
          <>
            , and up to {PENDING_VENUE_EVENTS_MAX} events you add at a venue you direct, counted
            separately
          </>
        )}
        . Once an editor has looked at a gig, it leaves this list after its date.
      </p>
    </Card>
  );
}

function Gig({ gig }: { gig: MyGig }) {
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-lg wrap-anywhere">
          {gig.path ? <Link href={gig.path}>{gig.title}</Link> : gig.title}
        </h3>
        <Tag tone={GIG_STATUS_TONES[gig.status]}>{gigStatusLabel(gig.status)}</Tag>
      </div>
      {gig.start && (
        <p className="mt-1 text-sm text-muted">
          <time dateTime={gig.start}>{formatSocietyDate(gig.start)}</time>
        </p>
      )}
    </li>
  );
}
