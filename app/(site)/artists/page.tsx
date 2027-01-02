import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ArtistCard } from "@/components/artists/artist-card";
import { PageHeader } from "@/components/layout/page-header";
import { PageLoading } from "@/components/layout/page-loading";
import { CardGrid } from "@/components/ui/card-grid";
import { listArtists } from "@/lib/artists/directory";
import type { DirectoryArtist } from "@/lib/artists/directory-state";
import { ACCOUNT_PATH } from "@/lib/site/navigation";

// The public Artist Directory (decision 0041): the acts of the Society's Artist members, with a photo
// and how to book them. Artists write their own listings on My Account, and nobody reviews them
// first; an administrator can hide one. The listings are read at request time, below the page
// header, so one that's hidden or opted out is gone the next time someone looks.

export const metadata: Metadata = {
  title: "Artist Directory · Ozark Blues Society",
  description:
    "Blues bands and solo artists to book: the Ozark Blues Society's Artist members, and how to reach them.",
};

export default function ArtistsPage() {
  return (
    <>
      <PageHeader
        title="Artist Directory"
        intro="Bands and solo artists who are members of the Society, and how to book them."
      />
      <Suspense fallback={<PageLoading />}>
        <Artists />
      </Suspense>
    </>
  );
}

async function Artists() {
  const artists = await loadArtists();
  if (artists === "unavailable") {
    return (
      <div className="mx-auto w-full max-w-site px-gutter py-10">
        <p role="alert" className="rounded-lg border border-danger bg-danger-soft p-4">
          The artists can&rsquo;t be shown right now. Please try again in a few minutes.
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-site px-gutter pt-7 pb-10 md:pb-section">
      {artists.length > 0 ? (
        <CardGrid>
          {artists.map((artist) => (
            <li key={artist.id}>
              <ArtistCard artist={artist} />
            </li>
          ))}
        </CardGrid>
      ) : (
        <p className="text-muted">No artists are listed yet. Check back soon.</p>
      )}
      <p className="mt-8">
        Artist members add their own listing on <Link href={ACCOUNT_PATH}>My Account</Link>.
      </p>
    </div>
  );
}

async function loadArtists(): Promise<DirectoryArtist[] | "unavailable"> {
  try {
    return await listArtists();
  } catch (error) {
    // Next.js's own signals (the request's prerender ending while the read waits) aren't failures.
    unstable_rethrow(error);
    console.error("Loading the Artist Directory failed:", error);
    return "unavailable";
  }
}
