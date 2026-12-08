import { SanityImage } from "@/components/blocks/sanity-image";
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
 * viewer, so it never reaches this component.
 */
export function BlogPostCard({ post, headingLevel }: { post: PostListItem; headingLevel: 2 | 3 }) {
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
        className="object-cover"
      />
    ) : (
      <PlaceholderPhoto tone={category.value ? PLACEHOLDER_TONES[category.value] : "night"} />
    ),
  };
  return post.access.allowed ? (
    <PostCard {...common} excerpt={postExcerpt(post.content)} />
  ) : (
    <PostCard {...common} locked />
  );
}
