import Link from "next/link";
import { Suspense } from "react";
import { SignInHereLink } from "@/components/classifieds/sign-in-here-link";
import { PageHeader } from "@/components/layout/page-header";
import { LISTING_DAYS } from "@/lib/listings/listing-state";
import { CLASSIFIEDS_PATH } from "@/lib/site/navigation";

// What a listing's address shows when there's no live listing there for this person: one that came
// down, one that never was, or one in Member Connect, for someone who isn't an active member
// (decision 0041). The page is the same for all of them, so it never tells anyone that a Member
// Connect listing is there. A member who's signed out can sign in and come back: the emails to a
// poster link here. The tab's title is the page's own (generateMetadata), because a not-found file
// below the root has none.
export default function ListingNotFound() {
  return (
    <>
      <PageHeader title="Page not found" intro="This page could not be found." />
      <div className="mx-auto w-full max-w-site px-gutter pt-8 pb-section">
        <p className="max-w-prose">
          A listing comes down after {LISTING_DAYS} days, or sooner if its poster removes it.
          Listings in Member Connect show only to members with an active membership, once they have
          signed in.
        </p>
        <ul className="mt-4 flex flex-col gap-2">
          <li>
            <Suspense>
              <SignInHereLink />
            </Suspense>
          </li>
          <li>
            <Link href={CLASSIFIEDS_PATH}>See the classifieds</Link>
          </li>
        </ul>
      </div>
    </>
  );
}
