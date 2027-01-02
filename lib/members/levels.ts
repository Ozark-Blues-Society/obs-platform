// The membership levels with their yearly dues and who each is for, as the board set them
// (docs/spec/board-decisions.md §1), for the Membership Benefits & Join page (backlog M-4). The
// benefits of each level are content, in Site settings; the prices are here, not in Sanity, because
// the Society charges them on Zeffy (decision 0007): on its membership form, one rate per level,
// and Sponsor on its sponsor form (decision 0026). A price change means changing the form's rate in
// Zeffy first, then this file.
//
// Plain Node can load this file (lib/zeffy/fixtures.ts takes its prices from here), so it imports
// only the levels, by relative path.
import { MEMBERSHIP_LEVELS, type MembershipLevel } from "../../sanity/schemas/options.ts";

export type LevelDues = {
  level: MembershipLevel;
  /** The level's name as the board writes it: "Artist". */
  title: string;
  /** What a year costs, in whole US dollars. */
  pricePerYear: number;
  /** Who the level is for, in the board's words. */
  forWhom: string;
};

const DUES = {
  individual: { pricePerYear: 30, forWhom: "Fans and individual musicians" },
  artist: { pricePerYear: 50, forWhom: "Bands and working artists" },
  sponsor: { pricePerYear: 500, forWhom: "Sponsors" },
} satisfies Record<MembershipLevel, Omit<LevelDues, "level" | "title">>;

/** Every level, cheapest first: the order of MEMBERSHIP_LEVELS. */
export const LEVEL_DUES: readonly LevelDues[] = MEMBERSHIP_LEVELS.map(({ value, title }) => ({
  level: value,
  title,
  ...DUES[value],
}));

/** "$30": a price in whole dollars, as the Join page shows it. */
export function formatDues(pricePerYear: number): string {
  return `$${pricePerYear.toLocaleString("en-US")}`;
}

/** What the cheapest level costs a year, "$30": the Join page and the home page start from it. */
export const LOWEST_DUES = formatDues(Math.min(...LEVEL_DUES.map((level) => level.pricePerYear)));

/**
 * How old members have to be (decision 0041), in the words the Join page, the privacy policy and
 * the terms of use share. It's legal text, so a change needs Parker's decision
 * (docs/HUMAN_GATES.md) and a new "Last updated" date on both legal pages. The website doesn't ask
 * anyone's age.
 */
export const AGE_RULE =
  "Members must be 13 or over, and members under 18 need a parent’s or guardian’s permission.";
