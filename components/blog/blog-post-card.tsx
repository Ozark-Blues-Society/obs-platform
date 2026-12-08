import { SanityImage } from "@/components/blocks/sanity-image";
import { lockWords } from "@/components/members/members-only-lock";
import { PlaceholderPhoto, type PlaceholderPhotoTone } from "@/components/ui/placeholder-photo";
import { PostCard } from "@/components/ui/post-card";
import {
  postCategory,
  postCover,
  postExcerpt,
  postTitle,
  publishTime,
  type PostCategory,
  type PostListItem,
} from "@/lib/blog/posts";
import { postPath } from "@/sanity/paths";

/** The drawn stage scene a post without a cover photo gets, by category, as in the concept. */
const PLACEHOLDER_TONES: Record<PostCategory, PlaceholderPhotoTone> = {
  recap: "night",
  "band-spotlight": "rust",
  "society-news": "brass",
  education: "green",
};

/**
 * A post's card in a list of posts, the blog's or the home page's latest posts. A members-only post
 * the viewer can't read shows its headline, category, date and cover photo, with a blurred stand-in
 * sentence for the summary: sanity/content left the summary out of Sanity's answer for that
 * viewer, so it never reaches this component. Screen readers hear why instead, as the post's page
 * says it (sign in, join, renew, or another level).
 */
export function BlogPostCard({
  post,
  headingLevel,
  preload,
}: {
  post: PostListItem;
  headingLevel: 2 | 3;
  /** The first card of a list that opens the page: its photo is the page's largest paint. */
  preload?: boolean;
}) {
  const category = postCategory(post.category);
  const cover = postCover(post.coverImage);
  const common = {
    title: postTitle(post.title),
    href: postPath(post.slug),
    // Lists keep only posts with a publish date that reads (selectBlogPage).
    publishedAt: new Date(publishTime(post.publishedAt) ?? 0),
    category: category.title || undefined,
    membersOnly: post.visibility.audience !== "everyone",
    headingLevel,
    // The headline says what the post is, so the photo is decoration here.
    cover: cover ? (
      <SanityImage
        photo={{ ...cover, alt: "" }}
        fill
        sizes="(min-width: 72.5rem) 17rem, (min-width: 40rem) 50vw, 100vw"
        preload={preload}
        className="object-cover"
      />
    ) : (
      <PlaceholderPhoto tone={category.value ? PLACEHOLDER_TONES[category.value] : "night"} />
    ),
  };
  if (post.access.allowed) return <PostCard {...common} excerpt={postExcerpt(post.content)} />;
  // What the post's own page says in its place, worded for why this viewer can't read it.
  const lock = lockWords(post.access.reason, post.visibility, "post");
  return <PostCard {...common} locked lockedText={`${lock.title}. ${lock.description}`} />;
}
