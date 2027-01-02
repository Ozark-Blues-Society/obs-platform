"use server";

import { parseTags } from "next-sanity/live";
import { updateTag } from "next/cache";

/**
 * What an open page's <SanityLive> calls when an editor publishes: it clears the cached reads the
 * change touches, and the page comes back with the new content. next-sanity's own action only marks
 * them out of date, so the next visit, the open page's own refresh, would still get the old ones.
 * And from a preview, often the only page open while an editor works, it doesn't even do that.
 *
 * Like every Server Function, anyone can call it. All that does is make the site ask Sanity again.
 */
export async function refreshContent(unsafeTags: unknown): Promise<void> {
  for (const tag of parseTags(unsafeTags).tags) updateTag(tag);
}
