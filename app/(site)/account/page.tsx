import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getMyAccount } from "@/lib/account/my-account";
import { saveProfile } from "@/lib/account/profile-actions";
import { profileValues } from "@/lib/account/profile-state";
import { setArtistOptOut } from "@/lib/artists/artist-listing-actions";
import {
  artistListingStanding,
  isActiveArtist,
  type MyArtistListing,
} from "@/lib/artists/artist-listing-state";
import { getMyArtistListing } from "@/lib/artists/my-artist-listing";
import { signOut } from "@/lib/auth/actions";
import { EMAIL_CHANGE_PATH } from "@/lib/auth/email-change-state";
import { requireUser } from "@/lib/auth/user";
import { serverEnv } from "@/lib/env/server";
import type { MyGig } from "@/lib/gigs/my-gigs-state";
import { listMyListings } from "@/lib/listings/my-listings";
import { listingStanding, type MyListing } from "@/lib/listings/my-listings-state";
import { membershipStanding, type MembershipStanding } from "@/lib/members/membership";
import { ACCOUNT_PATH, NEW_LISTING_PATH } from "@/lib/site/navigation";
import { getDirectedVenueIds, getPublishedVenues, type MyVenue } from "@/lib/venues/directors";
import { gigSubmissionsOpen, listMemberGigs } from "@/sanity/content/gig-submissions";
import { getMemberPerks } from "@/sanity/content/member-perks";
import { ArtistListingCard } from "./artist-listing-card";
import { EmailChoicesCard } from "./email-choices-card";
import { GigsCard } from "./gigs-card";
import { ListingsCard } from "./listings-card";
import { MembershipCard } from "./membership-card";
import { PerksCard } from "./perks-card";
import { ProfileForm } from "./profile-form";
import { MyTickets } from "./tickets-card";
import { VENUES_CANT_SHOW, VenueCard } from "./venue-card";

export const metadata: Metadata = {
  title: "My Account · Ozark Blues Society",
};

// My Account (backlog M-8): the member's membership, their perks and their details (with links to
// change their password and their sign-in address, op-0vy.31), their email switches (decision
// 0016, while MailerLite is connected), and a summary of their classifieds listings (K-4; they
// renew and remove them on My listings). An Artist member gets a card for their listing in the public
// Artist Directory (decision 0041), and a venue's director one for each venue they direct (V-4). Members who paid on Zeffy get a link to manage their card and auto-renew there (M-6).
// Members-only, like all of /account (the proxy sends visitors to sign in). The heading and intro
// are part of the static shell; the rest needs the member, so it streams in at request time.
export default function AccountPage() {
  return (
    <>
      <PageHeader
        title="My Account"
        intro="Your membership, member perks and details, all in one place."
      />
      <div className="mx-auto w-full max-w-site px-gutter pb-12 sm:pb-16">
        <Suspense fallback={<p className="mt-8 text-muted">Loading your account…</p>}>
          <AccountSections />
        </Suspense>
      </div>
    </>
  );
}

async function AccountSections() {
  const [account, perks] = await Promise.all([getMyAccount(), getMemberPerks()]);
  const membership = membershipStanding(account, new Date());
  const emailChoices = Boolean(serverEnv("MAILERLITE_API_KEY").MAILERLITE_API_KEY);

  return (
    <>
      <p className="mt-8 text-lg wrap-break-word">
        You&rsquo;re signed in as <strong>{account.email}</strong>.
      </p>
      {/* One column on a phone, as wide as the page: without grid-cols-1 the column would grow to
          the longest unbroken text in a card (a long link in a perk) and the page would scroll
          sideways. */}
      <div className="mt-6 grid grid-cols-1 items-start gap-5 md:grid-cols-2 lg:grid-cols-3">
        <MembershipCard
          membership={membership}
          joinedAt={account.joinedAt}
          paidOnline={account.paidOnline}
          paymentInReview={account.paymentInReview}
        />
        <PerksCard
          membership={membership}
          perks={perks}
          paymentInReview={account.paymentInReview}
        />
        <Card as="section" aria-labelledby="details-heading" className="p-5.5">
          <p className="text-eyebrow text-accent-dark uppercase">Your info</p>
          <h2 id="details-heading" className="mt-1.5 text-h3">
            Your details
          </h2>
          <ProfileForm action={saveProfile} profile={profileValues(account)} />
          <p className="mt-2 border-t border-line pt-4 text-sm">
            <Link href="/account/password">Set or change your password</Link>
          </p>
          <p className="mt-2 text-sm">
            <Link href={EMAIL_CHANGE_PATH}>Change your sign-in email address</Link>
          </p>
        </Card>
        {/* Its own boundary: it waits on MailerLite, and the rest of the page doesn't. */}
        {emailChoices && (
          <Suspense
            fallback={
              <Card className="p-5.5">
                <p className="text-muted">Loading your email choices…</p>
              </Card>
            }
          >
            <EmailChoicesCard />
          </Suspense>
        )}
      </div>
      {/* An Artist member's listing in the public Artist Directory (decision 0041), or a former
          one's: where it stands, and the way to change it and to opt out. Its own boundary, and
          nobody else sees anything of it. */}
      <Suspense
        fallback={
          isActiveArtist(membership) ? (
            <p className="mt-8 text-muted">Loading your artist listing…</p>
          ) : null
        }
      >
        <ArtistListing membership={membership} />
      </Suspense>
      {/* Its own boundary: it waits on Zeffy, and the rest of the page doesn't wait or fail with it. */}
      <Suspense fallback={<p className="mt-8 text-muted">Loading your tickets…</p>}>
        <MyTickets />
      </Suspense>
      {/* A card for each venue the member directs (V-4, decision 0030), with the way in to add an
          event there. Its own boundary, as the gigs below: it waits on Sanity. Without a fallback,
          so nobody else sees anything of it. */}
      {gigSubmissionsOpen && (
        <Suspense fallback={null}>
          <Venues />
        </Suspense>
      )}
      {/* The member's gigs and active members' way in to submit them (N-1, N-3, decisions 0003 and
          0041), once the website can write to Sanity. Its own boundary: it waits on Sanity, and the
          rest of the page doesn't wait or fail with it. Anyone else sees it only for gigs they sent
          before, so they aren't told it's loading. */}
      {gigSubmissionsOpen && (
        <Suspense
          fallback={
            membership.kind === "active" ? (
              <p className="mt-8 text-muted">Loading your gigs…</p>
            ) : null
          }
        >
          <Gigs membership={membership} />
        </Suspense>
      )}
      {/* Its own boundary: the rest of the page doesn't wait for the listings, or fail with them. */}
      <Suspense fallback={<p className="mt-8 text-muted">Loading your listings…</p>}>
        <Listings />
      </Suspense>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <ButtonLink href={NEW_LISTING_PATH} variant="dark" size="sm">
          Post a classifieds listing
        </ButtonLink>
        <form action={signOut}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>
    </>
  );
}

async function ArtistListing({ membership }: { membership: MembershipStanding }) {
  const user = await requireUser(ACCOUNT_PATH);
  let listing: MyArtistListing | null;
  try {
    listing = await getMyArtistListing(user.id);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the member's artist listing for My Account failed:", error);
    // Said to an Artist member only: nobody else expects one.
    if (!isActiveArtist(membership)) return null;
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        Your artist listing can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }
  const standing = artistListingStanding(listing, membership);
  if (!standing) return null;
  return (
    <ArtistListingCard
      listing={listing}
      standing={standing}
      canEdit={isActiveArtist(membership)}
      setOptOut={setArtistOptOut}
    />
  );
}

async function Venues() {
  const user = await requireUser(ACCOUNT_PATH);
  let ids: string[] = [];
  let venues: MyVenue[] = [];
  try {
    ids = await getDirectedVenueIds(user.id);
    if (ids.length > 0) venues = await getPublishedVenues(ids);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the member's venues for My Account failed:", error);
    // Said to a director only: no one else has a venue to miss.
    if (ids.length === 0) return null;
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        {VENUES_CANT_SHOW}
      </p>
    );
  }
  return venues.map((venue) => <VenueCard key={venue.id} venue={venue} />);
}

async function Gigs({ membership }: { membership: MembershipStanding }) {
  const user = await requireUser(ACCOUNT_PATH);
  let gigs: MyGig[] | null;
  try {
    gigs = await listMemberGigs(user.id);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the member's gigs for My Account failed:", error);
    gigs = null;
  }
  return <GigsCard membership={membership} gigs={gigs} now={new Date()} />;
}

async function Listings() {
  const user = await requireUser(ACCOUNT_PATH);
  let listings: MyListing[];
  try {
    listings = await listMyListings(user.id);
  } catch (error) {
    console.error("Loading the member's listings for My Account failed:", error);
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        Your classifieds listings can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }
  const now = new Date();
  return (
    <ListingsCard
      items={listings.map((listing) => ({ listing, standing: listingStanding(listing, now) }))}
    />
  );
}
