import type { ReactNode } from "react";
import { Prose } from "@/components/blocks/prose";

/**
 * A legal page's text (backlog P-7): the privacy policy or the terms of use, with the Society's
 * answers (decision 0029). Any change to its wording is Parker's decision (docs/HUMAN_GATES.md,
 * legal and policy text).
 */
export function LegalText({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-site px-gutter pt-8 pb-section">
      <Prose>{children}</Prose>
    </div>
  );
}

/**
 * Marks wording that waits for the Society's lawyer (decision 0029, items 7 and 11). It goes, with
 * whatever the lawyer changes, once Parker reports the answer, which the launch waits for
 * (docs/launch/launch-runbook.md, section 10).
 */
export function ForClientReview() {
  return (
    <mark className="rounded-sm bg-accent-soft px-1 text-ink">
      [For client review: the Society&rsquo;s lawyer still has to check this]
    </mark>
  );
}
