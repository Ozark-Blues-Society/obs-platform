import { cx } from "@/lib/cx";
import { POSTED_BY, type PostedBy } from "@/lib/events/posted-by";
import { PostedByMark } from "./posted-by-mark";

/** The key to the date chips' and the calendar's colors and marks (decision 0041). */
export function PostedByKey({ className }: { className?: string }) {
  return (
    <ul aria-label="Key" className={cx("flex flex-wrap gap-x-4 gap-y-1 text-small", className)}>
      {(Object.keys(POSTED_BY) as PostedBy[]).map((postedBy) => (
        <li key={postedBy} className="flex items-center gap-1.5">
          <PostedByMark postedBy={postedBy} className="size-4" />
          Posted by {POSTED_BY[postedBy]}
        </li>
      ))}
    </ul>
  );
}
