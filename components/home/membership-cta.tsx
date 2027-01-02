import { useId } from "react";
import { ButtonLink } from "@/components/ui/button";

type MembershipCtaProps = {
  /** "Membership starts at $30 a year." */
  heading: string;
  text?: string;
  /** The button: "See membership benefits", to Membership Benefits & Join. */
  action: { label: string; href: string };
};

/** The plum band that asks visitors to join. */
export function MembershipCta({ heading, text, action }: MembershipCtaProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="bg-primary py-14 text-white">
      <div className="mx-auto flex max-w-site flex-wrap items-center justify-between gap-5 px-gutter">
        <div>
          <h2 id={headingId}>{heading}</h2>
          {text && <p className="mt-2 text-lead text-pretty text-muted-on-dark">{text}</p>}
        </div>
        <ButtonLink href={action.href}>{action.label}</ButtonLink>
      </div>
    </section>
  );
}
