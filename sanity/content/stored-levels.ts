// The membership levels as Sanity stores them on a page, post, event or Site settings row. Content
// saved before decision 0041 may still name Band or Business, which no member has any more, so
// everything that reads stored levels goes through here: each old name counts as the level in its
// place (RETIRED_LEVELS). Without that, such content would be for nobody. No server code, so tests
// run the GROQ with groq-js.
import { RETIRED_LEVELS } from "../schemas/options";

/** The levels a stored list names today, each once. An unknown name stays, and matches no member. */
export function currentLevels(stored: readonly string[]): string[] {
  return [
    ...new Set(
      stored.map((level) => RETIRED_LEVELS.find(({ value }) => value === level)?.now ?? level),
    ),
  ];
}

/**
 * GROQ that is true when the stored list `levels` names the level in `param`, such as
 * "$memberLevel", or an old level it replaced: the same rule as currentLevels().
 */
export function namesLevel(param: string, levels = "levels"): string {
  const old = RETIRED_LEVELS.map(
    ({ value, now }) => `(${param} == "${now}" && "${value}" in ${levels})`,
  );
  return `(${[`${param} in ${levels}`, ...old].join(" || ")})`;
}
