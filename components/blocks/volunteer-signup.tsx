import type { ReactNode } from "react";
import { connection } from "next/server";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import { volunteerSignupAction } from "@/lib/volunteer/signup";
import type { HelpOption } from "@/lib/volunteer/signup-state";
import { volunteerSignupsOpen } from "@/sanity/content/volunteer-coordinator";
import { VolunteerForm } from "./volunteer-form";

/**
 * A page's Form block with the volunteer sign-up (backlog P-5): its heading and introduction, then
 * the form, whose sign-ups go by email to the volunteer coordinator. Until Site settings has the
 * coordinator's address, a marked placeholder says sign-ups open soon, as the Join page does
 * without its form. It reads the request, so render it inside `<Suspense>`.
 */
export async function VolunteerSignup({
  id,
  heading,
  intro,
  helpWith,
  path,
}: {
  /** Tells this block apart on the page, for its heading's id. */
  id: string;
  heading?: string;
  intro?: string;
  helpWith: readonly HelpOption[];
  /** The page's path, which the email to the coordinator names. */
  path: string;
}) {
  // The form's Server Function seals in the moment the page was made, so that's now, never when
  // the site was built.
  await connection();
  const open = await volunteerSignupsOpen();
  return (
    <VolunteerSignupBlock id={id} heading={heading} intro={intro}>
      {open ? (
        <VolunteerForm
          action={volunteerSignupAction(
            helpWith.map((option) => option.value),
            path,
          )}
          helpWith={helpWith}
        />
      ) : (
        <div className="rounded-card border-2 border-dashed border-line-strong p-5">
          <Tag tone="accent">Placeholder</Tag>
          <p className="mt-2">
            Online volunteer sign-up opens soon. The form appears here once the Society has set up
            where sign-ups go.
          </p>
        </div>
      )}
    </VolunteerSignupBlock>
  );
}

/** The block's card: the heading (or, without one, a name for screen readers) and introduction. */
export function VolunteerSignupBlock({
  id,
  heading,
  intro,
  children,
}: {
  id: string;
  heading?: string;
  intro?: string;
  children: ReactNode;
}) {
  const headingId = `${id}-heading`;
  return (
    <Card
      as="section"
      aria-labelledby={heading ? headingId : undefined}
      aria-label={heading ? undefined : "Volunteer sign-up"}
      className="w-full max-w-prose p-6"
    >
      {heading && (
        <h2 id={headingId} className="text-h3">
          {heading}
        </h2>
      )}
      {intro && <p className="mt-1 text-muted">{intro}</p>}
      <div className={heading || intro ? "mt-5" : undefined}>{children}</div>
    </Card>
  );
}
