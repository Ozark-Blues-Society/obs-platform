import Link from "next/link";
import { MembersOnlyLock } from "@/components/members/members-only-lock";
import { CardGrid } from "@/components/ui/card-grid";
import { PillLinks } from "@/components/ui/pill-links";
import { LISTING_CATEGORIES, type ListingCategory } from "@/lib/listings/listing-state";
import { categoryTitle } from "@/lib/listings/moderation-state";
import { classifiedsHref, listingsSummary, type PublicListing } from "@/lib/listings/public-state";
import type { LockReason } from "@/lib/members/access";
import { ListingCard } from "./listing-card";
import { PostListingLink } from "./post-listing-link";

type ClassifiedsListProps = {
  /** The live listings of the category picked, newest first; none when it's locked. */
  listings: readonly PublicListing[];
  /** The category picked, or null for every listing the viewer sees. */
  category: ListingCategory | null;
  /** Why the viewer can't see the category picked (Member Connect), or null when they can. */
  locked: LockReason | null;
  /** Whether someone is signed in: a visitor's "Post a listing" asks them to sign in or join. */
  signedIn: boolean;
};

/**
 * The classifieds (backlog K-3): the category pills and "Post a listing", then the live listings'
 * cards. Each category has its own web address (?category=), so a filter works without
 * JavaScript and can be shared. Member Connect is for active members (decision 0041): everyone
 * else gets the members-only lock in its place, and "All" leaves its listings out for them.
 */
export function ClassifiedsList({ listings, category, locked, signedIn }: ClassifiedsListProps) {
  const lock = category && locked;
  return (
    <div className="mx-auto w-full max-w-site px-gutter pt-7 pb-10 md:pb-section">
      <div className="mb-4.5 flex flex-wrap items-center justify-between gap-3">
        <PillLinks
          label="Classifieds categories"
          links={[
            { label: "All", href: classifiedsHref(null), current: category === null },
            ...LISTING_CATEGORIES.map((option) => ({
              label: option.title,
              href: classifiedsHref(option.value),
              current: option.value === category,
            })),
          ]}
        />
        <PostListingLink signedIn={signedIn} />
      </div>
      {category === "member_connect" && (
        <p className="mb-4.5 max-w-prose">
          Find a buddy for a show, recommend an artist, or lend a hand at an event. Only members see
          these listings.
        </p>
      )}
      {/*
        A polite live region: following a pill keeps this element and changes its text, so screen
        readers say what the new list holds. (Next.js's route announcer reads only the page's
        heading.) With no listings, everyone sees it.
      */}
      <p role="status" className={listings.length === 0 && !lock ? "text-muted" : "sr-only"}>
        {lock
          ? `${categoryTitle(category)} is for members.`
          : listingsSummary(listings.length, category)}
        {listings.length === 0 && category && !lock && (
          <>
            {" "}
            <Link href={classifiedsHref(null)}>See all listings</Link>
          </>
        )}
      </p>
      {lock && (
        <MembersOnlyLock
          reason={lock}
          visibility={{ audience: "members" }}
          thing="category"
          returnTo={classifiedsHref(category)}
        />
      )}
      {listings.length > 0 && (
        <CardGrid>
          {listings.map((listing) => (
            <li key={listing.id}>
              <ListingCard listing={listing} />
            </li>
          ))}
        </CardGrid>
      )}
    </div>
  );
}
