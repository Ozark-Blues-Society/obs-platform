import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { newVenueEventPath } from "@/lib/site/navigation";
import type { MyVenue } from "@/lib/venues/directors";
import { venuePath } from "@/sanity/paths";

/** What My Account says when Sanity can't name the venues a member directs right now. */
export const VENUES_CANT_SHOW =
  "The venue you direct can't be shown right now. Please try again in a few minutes.";

/**
 * Your venue on My Account (decision 0030, backlog V-4): a venue the member directs, with its page
 * and the way in to add an event there. The form's page and its Server Function check again that
 * they direct it.
 */
export function VenueCard({ venue }: { venue: MyVenue }) {
  const headingId = `venue-${venue.id}`;
  return (
    <Card as="section" aria-labelledby={headingId} className="mt-8 p-5.5">
      <p className="text-eyebrow text-accent-dark uppercase">Your venue</p>
      <h2 id={headingId} className="mt-1.5 text-h3 wrap-anywhere">
        {/* A venue has a page once an editor gives it a web address. */}
        {venue.slug ? <Link href={venuePath(venue.slug)}>{venue.name}</Link> : venue.name}
      </h2>
      <p className="mt-3">
        You&rsquo;re this venue&rsquo;s director. Send its events to the Society&rsquo;s events
        calendar: an editor checks each one before it goes on the calendar, and My gigs shows where
        it stands.
      </p>
      <p className="mt-4">
        <ButtonLink href={newVenueEventPath(venue.id)} variant="dark" size="sm">
          Add an event <span className="sr-only">at {venue.name}</span>
        </ButtonLink>
      </p>
    </Card>
  );
}
