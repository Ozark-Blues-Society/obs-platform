/**
 * The one clock the e2e fixtures take their dates from: the run's E2E_CLOCK_ANCHOR, a time in
 * milliseconds that playwright.config.ts sets once per run. The fixtures load in more than one
 * process, at different times: in the stand-in for Sanity, which Playwright starts once per run, and
 * in each test worker, when it first loads a spec that imports them. When each read the clock
 * itself, a run that crossed midnight UTC had the stand-in show the events a day earlier than the
 * tests looked for them (bug op-73f.40). From one anchor, every process has the same dates.
 *
 * A stand-in started by hand needs the variable too, with the same value as the tests that use it:
 * `export E2E_CLOCK_ANCHOR=$(date +%s%3N)` before starting both.
 */

const DAY = 24 * 60 * 60 * 1000;

function readAnchor(): number {
  const value = process.env.E2E_CLOCK_ANCHOR ?? "";
  if (!/^\d+$/.test(value)) {
    throw new Error(
      `E2E_CLOCK_ANCHOR must be a time in milliseconds, like Date.now(), not "${value}". ` +
        "playwright.config.ts sets it for each run; a stand-in started by hand needs it too.",
    );
  }
  return Number(value);
}

const ANCHOR = readAnchor();

/** The time `days` days after the run started (before it, for a negative number). */
export const daysFromNow = (days: number) => new Date(ANCHOR + days * DAY).toISOString();

/** 01:00 UTC on the day `days` days after the day the run started, in UTC. */
export function startIn(days: number): string {
  const today = new Date(ANCHOR);
  return new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, 1),
  ).toISOString();
}
