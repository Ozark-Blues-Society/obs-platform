import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BlogList } from "@/components/blog/blog-list";
import { NOT_FOUND_TITLE } from "@/components/layout/not-found-content";
import { PageHeader } from "@/components/layout/page-header";
import { NewsletterBox } from "@/components/newsletter/newsletter-box";
import {
  blogCategory,
  blogPageNumber,
  blogTitle,
  POST_LIST_CONTENT,
  POST_LIST_ORDER,
  selectBlogPage,
  type PostListContent,
} from "@/lib/blog/posts";
import { PageLoading } from "@/components/layout/page-loading";
import { blogIsShown } from "@/lib/env/blog";
import { listGatedItems } from "@/sanity/content";

// The blog (backlog P-3): every post that's out, latest first, filtered by category with
// ?category=, in pages with ?page= (lib/blog/posts.ts). A scheduled post stays out of the list
// until its publish date, except in a preview.
//
// Posts are read through sanity/content, which leaves a members-only post's summary out of
// Sanity's answer for a viewer who may not read it. It reads the session, so the list renders at
// request time, below the page header.
//
// While the blog is hidden (decision 0041, lib/env/blog.ts), neither the list nor a post is found.
//
// The list ends with the newsletter signup box (decision 0015) while MailerLite is connected
// (MAILERLITE_API_KEY). It's decided with the list, at request time, never when the site is built.

export async function generateMetadata({ searchParams }: PageProps<"/blog">): Promise<Metadata> {
  if (!blogIsShown()) return { title: NOT_FOUND_TITLE };
  // The page the list shows, which for an address past the last page is the last one.
  const { category, page } = await readBlogPage(await searchParams);
  return {
    title: blogTitle(category, page),
    description:
      "The Ozark Blues Society's blog: show recaps, band spotlights, lessons and Society news.",
  };
}

export default function BlogPage({ searchParams }: PageProps<"/blog">) {
  if (!blogIsShown()) notFound();
  return (
    <>
      <PageHeader
        title="The Blog"
        intro="Show recaps, band spotlights, lessons and news from the Society."
      />
      <Suspense fallback={<PageLoading />}>
        <Posts searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Posts({ searchParams }: Pick<PageProps<"/blog">, "searchParams">) {
  const page = await readBlogPage(await searchParams);
  return (
    <BlogList {...page}>
      <NewsletterBox className="mt-7" />
    </BlogList>
  );
}

/**
 * The page of the blog an address asks for, as this viewer sees it. The list and the tab title both
 * read it, so screen readers hear the page that's shown. sanity/content caches its answer per
 * viewer level, so the second read costs no second fetch.
 */
async function readBlogPage(query: Awaited<PageProps<"/blog">["searchParams"]>) {
  const category = blogCategory(query.category);
  const [posts, { isEnabled: preview }] = await Promise.all([
    listGatedItems<"post", PostListContent>("post", POST_LIST_CONTENT, { order: POST_LIST_ORDER }),
    draftMode(),
  ]);
  const page = blogPageNumber(query.page);
  return { category, ...selectBlogPage(posts, { category, page, now: new Date(), preview }) };
}
