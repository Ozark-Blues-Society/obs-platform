import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { ButtonLink } from "@/components/ui/button";
import { saveArtistListing } from "@/lib/artists/artist-listing-actions";
import { isActiveArtist, type MyArtistListing } from "@/lib/artists/artist-listing-state";
import {
  getMyArtistListing,
  getMyMembership,
  signMyArtistPhoto,
} from "@/lib/artists/my-artist-listing";
import { requireUser } from "@/lib/auth/user";
import type { MembershipStanding } from "@/lib/members/membership";
import { ACCOUNT_PATH, ARTIST_LISTING_PATH, CONTACT_PATH, JOIN_PATH } from "@/lib/site/navigation";
import { formatSocietyDate } from "@/lib/society-time";
import { ArtistListingForm } from "./artist-listing-form";

export const metadata: Metadata = {
  title: "Your artist listing · Ozark Blues Society",
};

// An Artist member's listing for the public Artist Directory (decision 0041): what it says, and how
// to reach the act. Members-only, like all of /account (the proxy sends visitors to sign in). Only
// members with an active Artist membership get the form; the Server Function
// (lib/artists/artist-listing-actions.ts) and the database check it too. The heading and intro are
// the static shell; the rest needs the member, so it streams in at request time.
export default function ArtistListingPage() {
  return (
    <>
      <PageHeader
        title="Your artist listing"
        intro="What people see of your act in the Society's Artist Directory, where they find artists to book."
      />
      <div className="mx-auto w-full max-w-site px-gutter pb-12 sm:pb-16">
        <div className="max-w-2xl">
          <p className="mt-8">
            <Link href={ACCOUNT_PATH} className="text-sm">
              Back to My Account
            </Link>
          </p>
          <Suspense fallback={<p className="mt-8 text-muted">Loading the form…</p>}>
            <ArtistListing />
          </Suspense>
        </div>
      </div>
    </>
  );
}

async function ArtistListing() {
  const user = await requireUser(ARTIST_LISTING_PATH);
  let membership: MembershipStanding;
  let listing: MyArtistListing | null;
  let photoUrl: string | null;
  try {
    [membership, listing] = await Promise.all([
      getMyMembership(user.id),
      getMyArtistListing(user.id),
    ]);
    photoUrl = listing?.photoPath ? await signMyArtistPhoto(listing.photoPath) : null;
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the member's artist listing failed:", error);
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        Your listing can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }

  if (!isActiveArtist(membership)) return <NotAnArtist membership={membership} />;

  return (
    <>
      <div className="mt-8 max-w-xl rounded-lg border border-accent bg-accent-soft p-4 text-ink">
        <WhoSeesIt listing={listing} />
      </div>
      <ArtistListingForm save={saveArtistListing} listing={listing} photoUrl={photoUrl} />
    </>
  );
}

/** Above the form: who sees what the artist writes in it, as things stand. */
function WhoSeesIt({ listing }: { listing: MyArtistListing | null }) {
  if (listing?.hidden) {
    return (
      <p>
        <strong>An administrator has hidden your listing,</strong> so people can&rsquo;t see it. You
        can still change it here. If you have a question about it,{" "}
        <Link href={CONTACT_PATH}>contact the Society</Link>.
      </p>
    );
  }
  if (listing?.optedOut) {
    return (
      <p>
        <strong>You&rsquo;ve opted out of the Artist Directory,</strong> so your listing isn&rsquo;t
        public. You can still change it here. Once you opt back in on{" "}
        <Link href={ACCOUNT_PATH}>My Account</Link>, anyone can see it, members or not.
      </p>
    );
  }
  return (
    <p>
      <strong>Your listing is public.</strong> Once it&rsquo;s filled in, anyone can see it in the
      Artist Directory, members or not, and search engines can find it. It shows while your Artist
      membership is active. You can opt out of the directory, or back in, on{" "}
      <Link href={ACCOUNT_PATH}>My Account</Link> at any time.
    </p>
  );
}

/** For a member who isn't an active Artist: why there's no form, and what they can do. */
function NotAnArtist({ membership }: { membership: MembershipStanding }) {
  const [message, action] =
    membership.kind === "active"
      ? [
          "The Artist Directory is for Artist members, and your membership is at another level.",
          "See the membership levels",
        ]
      : membership.kind === "lapsed"
        ? [
            `Your membership ended on ${formatSocietyDate(membership.expiresAt)}. The Artist Directory is for members whose Artist membership is active.`,
            "Renew your membership",
          ]
        : [
            "The Artist Directory is for members whose Artist membership is active.",
            "Join the Society",
          ];
  return (
    <div className="mt-8">
      <p>{message}</p>
      <p className="mt-6">
        <ButtonLink href={JOIN_PATH}>{action}</ButtonLink>
      </p>
    </div>
  );
}
