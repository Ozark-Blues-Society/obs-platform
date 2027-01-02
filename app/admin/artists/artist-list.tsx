"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ArtistContacts } from "@/components/artists/artist-contacts";
import { ArtistPhoto } from "@/components/artists/artist-photo";
import { Button } from "@/components/ui/button";
import { FormError, SuccessBox } from "@/components/ui/form-fields";
import { PlaceholderPhoto } from "@/components/ui/placeholder-photo";
import { Tag } from "@/components/ui/tag";
import {
  STANDING_LABELS,
  hideValue,
  type AdminArtistListing,
  type HideListingState,
} from "@/lib/admin/artist-listings-state";
import { memberPath } from "@/lib/admin/member-payments-state";

type HideListingAction = (state: HideListingState, formData: FormData) => Promise<HideListingState>;

/**
 * The artist listings, each with a Hide or Show again button. One form holds every button, so the
 * outcome stays on screen after the list refreshes.
 */
export function ArtistList({
  listings,
  action,
}: {
  listings: AdminArtistListing[];
  action: HideListingAction;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });

  return (
    <form action={formAction} className="mt-8">
      {/* Always in the page, so screen readers announce the message when it appears. Messages
          are hidden while the form sends again, so a repeated one is announced again. */}
      <div role="status">
        {!pending && state.status === "done" && (
          <SuccessBox className="mb-4">{state.message}</SuccessBox>
        )}
      </div>
      {!pending && state.status === "error" && (
        <FormError className="mb-4">{state.message}</FormError>
      )}
      {listings.length === 0 ? (
        <p className="text-muted">No artist has filled in a listing yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-card border border-line bg-surface">
          {listings.map((listing) => {
            const { id, actName, photo, member, standing } = listing;
            const hidden = standing === "hidden";
            return (
              <li key={id} className="flex flex-wrap items-start gap-x-4 gap-y-3 p-4">
                <div className="aspect-4/3 w-24 flex-none overflow-hidden rounded-lg bg-primary-dark">
                  {photo ? (
                    <ArtistPhoto src={photo} alt={`Photo of ${actName}`} />
                  ) : (
                    <PlaceholderPhoto />
                  )}
                </div>
                <div className="min-w-0 flex-[1_1_12rem]">
                  <h2 className="font-sans text-body font-semibold wrap-break-word">{actName}</h2>
                  <p className="mt-1">
                    <Tag tone={hidden ? "danger" : standing === "public" ? "success" : "muted"}>
                      {STANDING_LABELS[standing]}
                    </Tag>
                  </p>
                  <p className="mt-1 text-sm wrap-anywhere">
                    Member: <Link href={memberPath(member.id)}>{member.name}</Link>
                  </p>
                  <ArtistContacts actName={actName} contact={listing} className="mt-1" />
                </div>
                <Button
                  type="submit"
                  name="change"
                  value={hideValue(id, !hidden)}
                  size="sm"
                  variant={hidden ? "approve" : "reject"}
                  pending={pending}
                  aria-label={hidden ? `Show again: ${actName}` : `Hide ${actName}`}
                >
                  {hidden ? "Show again" : "Hide"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );
}
