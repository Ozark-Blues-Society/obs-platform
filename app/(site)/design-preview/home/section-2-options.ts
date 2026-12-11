import { PREVIEW_PAGES } from "../sample-content";

/**
 * The looks for the home page's section 2, the upcoming events under the hero, that Parker picks
 * from (decision 0024 §3), each on its own copy of the home preview. "approved" is the D-4 design,
 * which the home page itself keeps until he picks.
 */
export const SECTION_2_OPTIONS = {
  approved: { label: "As approved", href: PREVIEW_PAGES.home.href },
  a: { label: "A: Tickets", href: `${PREVIEW_PAGES.home.href}/option-a` },
  b: { label: "B: Show bill", href: `${PREVIEW_PAGES.home.href}/option-b` },
  c: { label: "C: Spotlight", href: `${PREVIEW_PAGES.home.href}/option-c` },
} as const;

export type Section2Option = keyof typeof SECTION_2_OPTIONS;
