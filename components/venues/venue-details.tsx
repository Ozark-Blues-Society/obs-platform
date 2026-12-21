import { Detail } from "@/components/events/event-details";
import { Card } from "@/components/ui/card";

type VenueDetailsProps = {
  address?: string | null;
  /** A map link: shown as "Map and directions" if it's a web address. */
  mapUrl?: string | null;
  /** From the venue's Directory entry, which everyone may see (decision 0024). */
  capacity?: string | null;
  pay?: string | null;
  notes?: string | null;
};

/**
 * A venue page's facts (backlog V-3): where it is, and the Directory entry's details everyone may
 * see. Never a booking contact: those stay in the venue directory, for Band, Business and Sponsor
 * members (decision 0001).
 */
export function VenueDetails({ address, mapUrl, capacity, pay, notes }: VenueDetailsProps) {
  const map = mapUrl && isWebAddress(mapUrl) ? mapUrl : null;
  return (
    // wrap-anywhere: a long web address in the notes, such as a booking form's, wraps instead of
    // widening the page.
    <Card as="section" aria-label="Venue details" className="p-5 wrap-anywhere">
      <dl className="grid gap-4">
        {(address || map) && (
          <Detail term="Where">
            {address && <p className="font-semibold whitespace-pre-line">{address}</p>}
            {map && (
              <p className="text-small">
                <a href={map}>Map and directions</a>
              </p>
            )}
          </Detail>
        )}
        {capacity && (
          <Detail term="Capacity">
            <p>{capacity}</p>
          </Detail>
        )}
        {pay && (
          <Detail term="How it pays">
            <p>{pay}</p>
          </Detail>
        )}
        {notes && (
          <Detail term="Notes">
            <p className="whitespace-pre-line">{notes}</p>
          </Detail>
        )}
      </dl>
    </Card>
  );
}

function isWebAddress(value: string): boolean {
  const url = URL.parse(value);
  return url?.protocol === "https:" || url?.protocol === "http:";
}
