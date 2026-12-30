import { useId, type ComponentProps, type ReactNode } from "react";
import { CardGrid } from "@/components/ui/card-grid";
import { SectionHeading } from "@/components/ui/section-heading";

type CardSectionProps = Pick<
  ComponentProps<typeof SectionHeading>,
  "eyebrow" | "title" | "action"
> & {
  /** The cards, each in an `<li>`. */
  children?: ReactNode;
  /** Shown instead of the cards when there are none: "Nothing on the calendar yet." */
  emptyText?: string;
};

/** A home page section of cards (the latest posts) under a heading. */
export function CardSection({ eyebrow, title, action, children, emptyText }: CardSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mx-auto w-full max-w-site px-gutter">
      <SectionHeading id={headingId} eyebrow={eyebrow} title={title} action={action} />
      {emptyText ? <p className="text-muted">{emptyText}</p> : <CardGrid>{children}</CardGrid>}
    </section>
  );
}
