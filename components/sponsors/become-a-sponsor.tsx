import { useId } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cx } from "@/lib/cx";
import { JOIN_AS_SPONSOR_PATH } from "@/lib/site/navigation";

/**
 * The Sponsors page's plum band. Sponsor is a membership level (board decisions §1), so its
 * button goes to the Sponsor section of Membership Benefits & Join.
 */
export function BecomeASponsor({ className }: { className?: string }) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cx(
        "flex flex-wrap items-center justify-between gap-5 rounded-card bg-primary p-8 text-white",
        className,
      )}
    >
      <div>
        <h2 id={headingId} className="text-h3">
          Become a sponsor
        </h2>
        <p className="mt-1">Support live blues in the Ozarks, and see your business here.</p>
      </div>
      <ButtonLink href={JOIN_AS_SPONSOR_PATH}>Join as a sponsor</ButtonLink>
    </section>
  );
}
