import { cx } from "@/lib/cx";
import type { PostedBy } from "@/lib/events/posted-by";

// Each mark is one 16 by 16 shape with its picture cut out of it, so whatever is behind it shows
// through, and in forced-colors mode the two still differ.
const SHAPES: Record<PostedBy, string> = {
  // A square with a star.
  society:
    "M3 0h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" +
    "M8 2.8 9.47 6.38 13.33 6.67 10.38 9.17 11.29 12.93 8 10.9 4.71 12.93 5.62 9.17 2.67 6.67 6.53 6.38z",
  // A circle with a person.
  member:
    "M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0z" +
    "M8 3.2a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2z" +
    "M3.3 12.8c.4-2.4 2.2-3.6 4.7-3.6s4.3 1.2 4.7 3.6z",
};

type PostedByMarkProps = {
  postedBy: PostedBy;
  /** Its size: `size-4` beside text. */
  className?: string;
  /** In the color of the text around it, as on a solid chip, instead of its own. */
  plain?: boolean;
};

/**
 * The mark that says who posted an event (decision 0041): a square with a star for the Society, a
 * circle with a person for a member, each in its own color. The shapes tell them apart without the
 * colors. Decorative: say who in words next to it, or in the name of the link it's in.
 */
export function PostedByMark({ postedBy, className, plain }: PostedByMarkProps) {
  return (
    // The color is on the span: in forced-colors mode browsers replace it there, and the drawing
    // takes the text's color. A color of its own on the <svg> would stay.
    <span
      className={cx(
        "inline-flex flex-none",
        !plain && (postedBy === "member" ? "text-member" : "text-society"),
        className,
      )}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 16 16"
        fill="currentColor"
        fillRule="evenodd"
        className="size-full"
      >
        <path d={SHAPES[postedBy]} />
      </svg>
    </span>
  );
}
