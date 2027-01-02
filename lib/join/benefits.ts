// What each membership level's card on the Join page (backlog M-4) lists, from Site settings'
// benefits table (siteSettings.membershipBenefits, board decisions §1). In the board's table every
// level gets everything Individual gets, so the other cards say "Everything in Individual, plus" and
// list only what's new: short cards instead of long ones on a phone. A card builds on the nearest
// level before it whose benefits it has all of: Sponsor skips Artist, whose Artist Directory
// listing it doesn't get (decision 0041). With no such level, the card lists all of its benefits.
import { MEMBERSHIP_LEVELS, type MembershipLevel } from "@/sanity/schemas/options";

/** A row of the benefits table. */
export type BenefitRow = {
  /** The row's _key: unique within the table. */
  key: string;
  /** For display: keeps a preview's edit markers. */
  text: string;
  levels: readonly MembershipLevel[];
};

export type LevelBenefits = {
  /** The nearest level before this one whose benefits this one gets too, if there is one. */
  includes?: MembershipLevel;
  /** This level's other benefits, in the table's order: all of them when `includes` is unset. */
  benefits: { key: string; text: string }[];
};

/** Each level's card contents, from the benefits table. */
export function benefitsByLevel(
  rows: readonly BenefitRow[],
): Record<MembershipLevel, LevelBenefits> {
  const result = {} as Record<MembershipLevel, LevelBenefits>;
  const before: { level: MembershipLevel; keys: Set<string> }[] = [];
  for (const { value: level } of MEMBERSHIP_LEVELS) {
    const own = rows.filter((row) => row.levels.includes(level));
    const keys = new Set(own.map((row) => row.key));
    const base = before.findLast(
      (each) => each.keys.size > 0 && [...each.keys].every((key) => keys.has(key)),
    );
    result[level] = base
      ? {
          includes: base.level,
          benefits: own.filter((row) => !base.keys.has(row.key)).map(display),
        }
      : { benefits: own.map(display) };
    before.push({ level, keys });
  }
  return result;
}

const display = ({ key, text }: BenefitRow) => ({ key, text });
