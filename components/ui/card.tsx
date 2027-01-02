import type { HTMLAttributes } from "react";
import { cx } from "@/lib/cx";

/** The card classes, for an element `<Card>` can't render (a link, a table wrapper). */
export const cardClasses = "rounded-card border border-transparent bg-surface";

type CardProps = HTMLAttributes<HTMLElement> & {
  /** `article` for a self-contained item (an event, a post), `li` inside a list. */
  as?: "div" | "article" | "section" | "li";
};

/** A flat panel, lighter than the page. It has no padding: add it with `className`. */
export function Card({ as: Element = "div", className, ...props }: CardProps) {
  return <Element className={cx(cardClasses, className)} {...props} />;
}
