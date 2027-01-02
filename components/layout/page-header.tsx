import type { ReactNode } from "react";

type PageHeaderProps = {
  /** The page's level-1 heading. */
  title: ReactNode;
  /** A sentence under the title. */
  intro?: ReactNode;
  /** A short label above the title. */
  eyebrow?: ReactNode;
  /** Anything else for the band, such as a "Members only" tag. */
  children?: ReactNode;
};

/** The plum band at the top of a page, holding its title (the concept's page header). */
export function PageHeader({ title, intro, eyebrow, children }: PageHeaderProps) {
  return (
    <div className="bg-primary text-white">
      <div className="mx-auto w-full max-w-site px-gutter pt-13 pb-12">
        {eyebrow && <p className="mb-2 text-eyebrow text-accent-light uppercase">{eyebrow}</p>}
        {/* A word too long for the line breaks instead of running past the screen's edge, as a long
            title can at a large text size on a phone, or a web address in an intro editors wrote. */}
        <h1 className="wrap-break-word">{title}</h1>
        {intro && (
          <p className="mt-3 max-w-prose text-lead wrap-break-word text-muted-on-dark">{intro}</p>
        )}
        {children}
      </div>
    </div>
  );
}
