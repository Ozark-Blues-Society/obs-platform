import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { submitsGigs } from "@/lib/members/access";
import type { MembershipStanding } from "@/lib/members/membership";
import { NEW_GIG_PATH } from "@/lib/site/navigation";

/**
 * My Account's way in to "Submit a gig" (decision 0003, backlog N-1), for members whose membership
 * is active at the Band, Business or Sponsor level. Nobody else sees it: Individual members don't
 * get the form. The form's page and its Server Function check the membership again.
 */
export function GigsCard({ membership }: { membership: MembershipStanding }) {
  if (membership.kind !== "active" || !submitsGigs(membership.level)) return null;
  return (
    <Card as="section" aria-labelledby="gigs-heading" className="p-5.5">
      <p className="text-eyebrow text-accent-dark uppercase">Events calendar</p>
      <h2 id="gigs-heading" className="mt-1.5 text-h3">
        Post your gigs
      </h2>
      <p className="mt-3">
        Playing a show? Send it to the Society&rsquo;s events calendar. An editor checks each gig
        before it goes on the calendar.
      </p>
      <p className="mt-4">
        <ButtonLink href={NEW_GIG_PATH} variant="dark" size="sm">
          Submit a gig
        </ButtonLink>
      </p>
    </Card>
  );
}
