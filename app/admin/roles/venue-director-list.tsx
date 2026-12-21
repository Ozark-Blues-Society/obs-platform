"use client";

import { useActionState } from "react";
import { ignorePress } from "@/components/ui/button";
import { FormError, SuccessBox } from "@/components/ui/form-fields";
import {
  VENUE_DIRECTOR_MESSAGES,
  removeLabel,
  venueRemovalValue,
  type RemoveVenueDirectorState,
  type VenueDirector,
} from "@/lib/admin/venue-directors-state";

type RemoveVenueDirectorAction = (
  state: RemoveVenueDirectorState,
  formData: FormData,
) => Promise<RemoveVenueDirectorState>;

/**
 * The venue directors, each venue with a Remove button. One form holds every button, so the
 * outcome stays on screen after the list refreshes, even when that person has left it.
 */
export function VenueDirectorList({
  directors,
  action,
}: {
  directors: VenueDirector[];
  action: RemoveVenueDirectorAction;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });

  return (
    <form action={formAction} className="mt-4">
      {/* Always in the page, so screen readers announce the message when it appears. Messages
          are hidden while the form sends again, so a repeated one is announced again. */}
      <div role="status">
        {!pending && state.status === "removed" && (
          <SuccessBox className="mb-4">{state.message}</SuccessBox>
        )}
      </div>
      {!pending && state.status === "error" && (
        <FormError className="mt-2 mb-4">{state.message}</FormError>
      )}
      {directors.length === 0 ? (
        <p className="text-muted">{VENUE_DIRECTOR_MESSAGES.none}</p>
      ) : (
        <ul className="divide-y divide-line rounded-card border border-line bg-surface">
          {directors.map((director) => (
            <li key={director.id} className="px-4 py-3">
              <p className="font-semibold">{director.name}</p>
              <p className="text-sm break-all text-muted">{director.email}</p>
              {!director.canDirect && (
                <p className="mt-1 text-sm">{VENUE_DIRECTOR_MESSAGES.cantDirect}</p>
              )}
              <ul
                aria-label={`Venues ${director.name} directs`}
                className="mt-2 flex flex-col gap-2"
              >
                {director.venues.map((venue) => (
                  <li key={venue.id}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span
                        className={
                          venue.published
                            ? "font-medium wrap-break-word"
                            : "font-medium wrap-break-word text-muted"
                        }
                      >
                        {venue.name ?? VENUE_DIRECTOR_MESSAGES.deletedVenue}
                      </span>
                      <button
                        type="submit"
                        name="remove"
                        value={venueRemovalValue(director.id, venue.id)}
                        // While a removal is sending, presses do nothing, but the button keeps
                        // focus (as Button's `pending` does). In forced colors it shows GrayText
                        // then, as a disabled button would.
                        aria-disabled={pending || undefined}
                        onClick={pending ? ignorePress : undefined}
                        aria-label={removeLabel(director.name, venue.name)}
                        className="text-sm font-semibold text-primary-light underline hover:text-primary aria-disabled:cursor-wait forced-colors:aria-disabled:text-[GrayText]"
                      >
                        Remove
                      </button>
                    </div>
                    {!venue.published && (
                      <p className="text-sm">{VENUE_DIRECTOR_MESSAGES.unpublished}</p>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
