// What each membership level's card on the Join page (backlog M-4) lists, from Site settings'
// benefits table (siteSettings.membershipBenefits, board decisions §1). In the board's table each
// level gets everything the level before it gets, so a card after the first says "Everything in
// <that level>, plus" and lists only what's new: four short cards instead of four long ones on a
// phone. If editors change the table so that a level lacks something the level before it has, that
// card lists all of its benefits instead.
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
  /** The level before this one, when this one gets all of its benefits too. */
  includes?: MembershipLevel;
  /** This level's other benefits, in the table's order: all of them when `includes` is unset. */
  benefits: { key: string; text: string }[];
};

/** Each level's card contents, from the benefits table. */
export function benefitsByLevel(
  rows: readonly BenefitRow[],
): Record<MembershipLevel, LevelBenefits> {
  const result = {} as Record<MembershipLevel, LevelBenefits>;
  let previous: { level: MembershipLevel; keys: Set<string> } | undefined;
  for (const { value: level } of MEMBERSHIP_LEVELS) {
    const own = rows.filter((row) => row.levels.includes(level));
    const keys = new Set(own.map((row) => row.key));
    const before = previous;
    const buildsOn =
      before !== undefined &&
      before.keys.size > 0 &&
      [...before.keys].every((key) => keys.has(key));
    result[level] = buildsOn
      ? {
          includes: before.level,
          benefits: own.filter((row) => !before.keys.has(row.key)).map(display),
        }
      : { benefits: own.map(display) };
    previous = { level, keys };
  }
  return result;
}

const display = ({ key, text }: BenefitRow) => ({ key, text });
