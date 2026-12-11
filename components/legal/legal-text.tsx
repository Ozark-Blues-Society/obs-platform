import type { ReactNode } from "react";
import { Prose } from "@/components/blocks/prose";
import { Tag } from "@/components/ui/tag";

/**
 * A legal page's text (backlog P-7): the privacy policy or the terms of use. Both are template
 * text until the Society approves them, which is Parker's decision (docs/HUMAN_GATES.md, legal and
 * policy text), so a notice above the text says so, and <ToConfirm> marks each detail the Society
 * still has to fill in or decide. The approved wording replaces the text and both marks.
 */
export function LegalText({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-site px-gutter pt-8 pb-section">
      <div className="max-w-prose rounded-card border-2 border-dashed border-line-strong p-5">
        <Tag tone="accent">For client review</Tag>
        <p className="mt-2">
          This is template text. The Ozark Blues Society hasn&rsquo;t reviewed or approved it yet,
          and it isn&rsquo;t legal advice. Words in brackets are details the Society still has to
          fill in or decide.
        </p>
      </div>
      <Prose className="mt-8">{children}</Prose>
    </div>
  );
}

/** A detail the Society still has to fill in or decide, marked in the text as [like this]. */
export function ToConfirm({ children }: { children: ReactNode }) {
  return <mark className="rounded-sm bg-accent-soft px-1 text-ink">[{children}]</mark>;
}
