import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { setListingHidden } from "@/lib/admin/artist-listing-actions";
import { listArtistListings } from "@/lib/admin/artist-listings";
import {
  ADMIN_ARTISTS_PATH,
  HIDE_LISTING_MESSAGES,
  type AdminArtistListing,
} from "@/lib/admin/artist-listings-state";
import { getRoles, requireUser } from "@/lib/auth/user";
import { ACCOUNT_PATH, ARTISTS_PATH } from "@/lib/site/navigation";
import { ArtistList } from "./artist-list";

export const metadata: Metadata = {
  title: "Artist Directory: hide a listing · Ozark Blues Society",
};

// Administrators only (decision 0041). The proxy sends visitors to sign in. This page checks the
// Administrator role, and so does the Server Function (lib/admin/artist-listing-actions.ts); row
// level security enforces it in the database. The heading and intro are the static shell; the rest
// needs the member, so it streams in at request time.
export default function AdminArtistsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 sm:py-12">
      <h1>Artist Directory</h1>
      <p className="mt-4 text-muted">
        Artist members write their own listings for the public{" "}
        <Link href={ARTISTS_PATH}>Artist Directory</Link>, and nobody checks them first. Hide a
        listing that shouldn&rsquo;t be there, and people stop seeing it at once. Its artist sees on
        My Account that it&rsquo;s hidden, and can still change it, so you can show it again once
        it&rsquo;s put right.
      </p>
      <Suspense fallback={<p className="mt-8 text-muted">Loading the listings…</p>}>
        <Listings />
      </Suspense>
    </div>
  );
}

async function Listings() {
  const user = await requireUser(ADMIN_ARTISTS_PATH);
  const listings = await loadListings(user.id);

  if (listings === "not-admin") {
    return (
      <p className="mt-8">
        {HIDE_LISTING_MESSAGES.notAdmin} <Link href={ACCOUNT_PATH}>Back to My Account</Link>
      </p>
    );
  }
  if (listings === "unavailable") {
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        The listings can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }
  return <ArtistList listings={listings} action={setListingHidden} />;
}

async function loadListings(
  userId: string,
): Promise<AdminArtistListing[] | "not-admin" | "unavailable"> {
  try {
    if (!(await getRoles(userId)).includes("admin")) return "not-admin";
    return await listArtistListings();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the artist listings failed:", error);
    return "unavailable";
  }
}
