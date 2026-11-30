// Site settings' "Zeffy sends renewal reminders" (decision 0007, backlog E-2), for the daily job
// (lib/jobs/daily.ts): while it's on, Zeffy's renewal reminders replace the site's, so members don't
// get both, and the job sends none. It's off until an editor turns it on and publishes, so the site
// sends its reminders while Site settings doesn't have it (or doesn't exist, or there's no Sanity
// project, as on a design preview).
//
// The job runs once a day, outside any page request, so this reads published content with the
// server's client, without preview markers. It asks Sanity's API rather than its CDN, so a change
// published just before a run counts, and gives up after a few seconds, so a slow answer can't
// hold up the run's emails (app/api/cron/daily/route.ts gives a run 15 seconds).
import "server-only";
import { isConfigured } from "../env";
import { client } from "../live";

/** The setting as it's stored: true, false, or null when it was never set. */
export const ZEFFY_SENDS_RENEWAL_REMINDERS_QUERY = `*[_id == "siteSettings"][0].zeffySendsRenewalReminders`;

/** How long the daily job waits for Sanity's answer. */
export const SETTING_TIMEOUT_MS = 3_000;

/**
 * Whether Zeffy sends the renewal reminders instead of the site: true only once an editor has
 * turned the setting on and published it. Throws when Sanity can't be read.
 */
export async function zeffySendsRenewalReminders(): Promise<boolean> {
  if (!isConfigured) return false;
  const value = await client.fetch<unknown>(
    ZEFFY_SENDS_RENEWAL_REMINDERS_QUERY,
    {},
    { perspective: "published", stega: false, useCdn: false, timeout: SETTING_TIMEOUT_MS },
  );
  return value === true;
}
