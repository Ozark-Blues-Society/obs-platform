import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tag, type TagTone } from "@/components/ui/tag";
import {
  isFilledIn,
  shortAddress,
  type ArtistListingStanding,
  type MyArtistListing,
  type OptOutResult,
} from "@/lib/artists/artist-listing-state";
import { ARTISTS_PATH, ARTIST_LISTING_PATH, CONTACT_PATH, JOIN_PATH } from "@/lib/site/navigation";
import { ArtistOptOut } from "./artist-opt-out";

const HEADING_ID = "artist-listing-heading";

const TAGS: Record<ArtistListingStanding, { tone: TagTone; text: string }> = {
  public: { tone: "success", text: "In the directory" },
  empty: { tone: "accent", text: "Not filled in" },
  "opted-out": { tone: "muted", text: "Opted out" },
  hidden: { tone: "danger", text: "Hidden" },
  ended: { tone: "muted", text: "Membership ended" },
  "other-level": { tone: "muted", text: "Not shown" },
};

const EXPLANATIONS: Record<ArtistListingStanding, ReactNode> = {
  public: (
    <>
      Your listing is in the public <Link href={ARTISTS_PATH}>Artist Directory</Link>. Anyone can
      see it, members or not, and search engines can find it.
    </>
  ),
  empty:
    "Artist members can have a listing in the public Artist Directory, where people find artists to book. Yours isn't filled in yet, so it isn't there.",
  "opted-out": "You've opted out of the Artist Directory, so you're not in it.",
  hidden: (
    <>
      An administrator has hidden your listing, so people can&rsquo;t see it. If you have a question
      about it, <Link href={CONTACT_PATH}>contact the Society</Link>.
    </>
  ),
  ended: (
    <>
      Your membership has ended, so your listing isn&rsquo;t shown. It comes back by itself when you{" "}
      <Link href={JOIN_PATH}>renew as an Artist member</Link>.
    </>
  ),
  "other-level":
    "The Artist Directory is for Artist members, and your membership is now at another level, so your listing isn't shown.",
};

/**
 * My Account's card for a member's listing in the public Artist Directory (decision 0041): where it
 * stands, what it says and how to change it, and the way to opt out or back in. Only for members
 * who have one, or can (artistListingStanding()).
 */
export function ArtistListingCard({
  listing,
  standing,
  canEdit,
  setOptOut,
}: {
  listing: MyArtistListing | null;
  standing: ArtistListingStanding;
  /** Their Artist membership is active, so the form takes changes. */
  canEdit: boolean;
  setOptOut: (input: { optedOut: boolean }) => Promise<OptOutResult>;
}) {
  const filledIn = listing !== null && isFilledIn(listing);
  const { tone, text } = TAGS[standing];
  return (
    <Card as="section" aria-labelledby={HEADING_ID} className="mt-8 p-5.5">
      <p className="text-eyebrow text-accent-dark uppercase">Artist Directory</p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id={HEADING_ID} tabIndex={-1} className="text-h3">
          Your artist listing
        </h2>
        <Tag tone={tone}>{text}</Tag>
      </div>
      <p className="mt-3">{EXPLANATIONS[standing]}</p>
      {filledIn && <Details listing={listing} />}
      <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-line pt-4">
        {canEdit && (
          <ButtonLink href={ARTIST_LISTING_PATH} variant="dark" size="sm">
            {filledIn ? "Edit your listing" : "Fill in your listing"}
          </ButtonLink>
        )}
        {listing && (
          <ArtistOptOut
            optedOut={listing.optedOut}
            offered={standing !== "empty"}
            headingId={HEADING_ID}
            setOptOut={setOptOut}
          />
        )}
      </div>
    </Card>
  );
}

/** What the listing says, as people see it in the directory. */
function Details({ listing }: { listing: MyArtistListing }) {
  const { actName, contactEmail, contactPhone, website, socialLinks } = listing;
  const rows: [string, ReactNode][] = [
    ["Act name", actName],
    ["Email", contactEmail],
    ["Phone", contactPhone],
    ["Website", website && shortAddress(website)],
    [
      "Social links",
      socialLinks.length > 0 && (
        <ul>
          {socialLinks.map((address) => (
            <li key={address}>{shortAddress(address)}</li>
          ))}
        </ul>
      ),
    ],
  ];
  return (
    <dl className="mt-3 grid grid-cols-1 gap-x-6 text-sm sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-y-1.5">
      {rows
        .filter(([, value]) => value)
        .map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="font-semibold text-ink">{term}</dt>
            {/* On a phone, each label sits right above its value, with room below the pair. */}
            <dd className="mb-2 wrap-anywhere sm:mb-0">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
