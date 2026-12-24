// Site settings' "Volunteer coordinator's email" (backlog P-5): where the volunteer sign-up form
// sends each sign-up (lib/volunteer/signup.ts). The address is the coordinator's own or a shared
// Society one, and nobody else gets it: the page asks only whether one is set, to show the form or
// a placeholder (components/blocks/volunteer-signup.tsx), and other queries of Site settings list
// the fields they read. Both read the published setting, so the form shows exactly while sign-ups
// have somewhere to go.
import "server-only";
import { cacheLife } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { looksLikeEmail } from "@/lib/auth/sign-in-state";
import { isConfigured } from "../env";
import { client, sanityFetch } from "../live";

export const VOLUNTEER_COORDINATOR_QUERY = `*[_id == "siteSettings"][0].volunteerCoordinatorEmail`;

/** How long sending a sign-up waits for Sanity's answer. */
export const COORDINATOR_TIMEOUT_MS = 3_000;

/** The setting's address, trimmed, or null when there's none or it isn't an email address. */
export function coordinatorAddress(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const address = value.trim();
  return looksLikeEmail(address) ? address : null;
}

/**
 * The published address, for sending a sign-up, or null while there's none (or no Sanity
 * project). It asks Sanity's API rather than its CDN, so an address an editor has just published
 * counts, and gives up after a few seconds. Throws when Sanity can't be read.
 */
export async function loadVolunteerCoordinator(): Promise<string | null> {
  if (!isConfigured) return null;
  const value = await client.fetch<unknown>(
    VOLUNTEER_COORDINATOR_QUERY,
    {},
    { perspective: "published", stega: false, useCdn: false, timeout: COORDINATOR_TIMEOUT_MS },
  );
  return coordinatorAddress(value);
}

/**
 * Whether the volunteer form has somewhere to send sign-ups: a published address. The answer is
 * cached, and Sanity Live refreshes it when an editor publishes Site settings. If Sanity can't be
 * reached, the page shows the placeholder, and a retry follows within minutes.
 */
export async function volunteerSignupsOpen(): Promise<boolean> {
  "use cache";
  if (!isConfigured) return false;
  try {
    const { data } = await sanityFetch({
      query: VOLUNTEER_COORDINATOR_QUERY,
      perspective: "published",
      stega: false,
    });
    return coordinatorAddress(data) !== null;
  } catch (error) {
    unstable_rethrow(error);
    console.error(
      "Reading the volunteer coordinator's address failed; showing a placeholder.",
      error,
    );
    cacheLife("minutes");
    return false;
  }
}
