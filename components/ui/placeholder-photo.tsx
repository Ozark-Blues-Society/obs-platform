import { cx } from "@/lib/cx";

export type PlaceholderPhotoTone = "blue" | "violet" | "plum" | "slate";

// A plain surface for each tone, so cards beside each other can differ.
const TONES: Record<PlaceholderPhotoTone, string> = {
  blue: "bg-primary-soft",
  violet: "bg-primary-light",
  plum: "bg-primary",
  slate: "bg-muted-soft",
};

type PlaceholderPhotoProps = {
  tone?: PlaceholderPhotoTone;
  /**
   * What the surface stands in for, for screen readers ("Placeholder photo: a band on stage").
   * Leave it out where it's only decoration: screen readers then skip it.
   */
  label?: string;
  className?: string;
};

/** A plain, flat surface where a photo goes, until there is one. It fills its container. */
export function PlaceholderPhoto({ tone = "blue", label, className }: PlaceholderPhotoProps) {
  return (
    <span
      className={cx("block size-full", TONES[tone], className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}
