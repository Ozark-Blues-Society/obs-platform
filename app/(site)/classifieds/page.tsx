import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ClassifiedsList } from "@/components/classifieds/classifieds-list";
import { PageHeader } from "@/components/layout/page-header";
import { PageLoading } from "@/components/layout/page-loading";
import type { ListingCategory } from "@/lib/listings/listing-state";
import { readClassifieds, type Classifieds } from "@/lib/listings/public";
import { classifiedsCategory, classifiedsTitle } from "@/lib/listings/public-state";

// The musician classifieds (backlog K-3): the live listings, newest first, filtered by category
// with ?category=. Everyone sees them, except Member Connect's, which are for active members;
// posting needs an active membership too (board-decisions §7, decision 0041). The listings and the
// viewer are read at request time, below the page header.

export async function generateMetadata({
  searchParams,
}: PageProps<"/classifieds">): Promise<Metadata> {
  const query = await searchParams;
  return {
    title: classifiedsTitle(classifiedsCategory(query.category)),
    description:
      "Find bandmates, gigs, gear and a buddy for the next show: Ozark Blues Society members' classifieds, reviewed before posting.",
  };
}

export default function ClassifiedsPage({ searchParams }: PageProps<"/classifieds">) {
  return (
    <>
      <PageHeader
        title="Musician Classifieds"
        intro="Find bandmates, gigs, gear and a buddy for the next show. Free for members, reviewed before posting."
      />
      <Suspense fallback={<PageLoading />}>
        <Listings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Listings({ searchParams }: Pick<PageProps<"/classifieds">, "searchParams">) {
  const query = await searchParams;
  const category = classifiedsCategory(query.category);
  const classifieds = await loadClassifieds(category);
  if (classifieds === "unavailable") {
    return (
      <div className="mx-auto w-full max-w-site px-gutter py-10">
        <p role="alert" className="rounded-lg border border-danger bg-danger-soft p-4">
          The listings can&rsquo;t be shown right now. Please try again in a few minutes.
        </p>
      </div>
    );
  }
  return <ClassifiedsList {...classifieds} category={category} />;
}

async function loadClassifieds(
  category: ListingCategory | null,
): Promise<Classifieds | "unavailable"> {
  try {
    return await readClassifieds(category);
  } catch (error) {
    // Next.js's own signals (the request's prerender ending while the read waits) aren't failures.
    unstable_rethrow(error);
    console.error("Loading the classifieds failed:", error);
    return "unavailable";
  }
}
