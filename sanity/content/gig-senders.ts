// Taking a deleted member's name off the gigs they sent (decision 0034), for the daily job's
// deletion of former members (lib/jobs/former-members.ts). A gig a member sent from My Account
// (decision 0003), or a venue's director an event at their venue (decision 0030), says who sent it
// under "Submitted by" (submittedBy): their name, their account's id and, for a director, the
// venue. Once the account is deleted, 5 years after their membership ended, the events stay in the
// calendar's history and "Submitted by" comes off every copy Sanity has: the draft, the published
// document and any version in a release. Nothing on it then says who sent it.
//
// It writes with the website's write token, which sanity/content/gig-submissions.ts hands it in
// server code. It isn't server-only itself, so e2e/daily-jobs.spec.ts can run it against the
// end-to-end tests' stand-in for Sanity.
import { createClient } from "next-sanity";
import type { GigSenderStore } from "@/lib/jobs/former-members";
import { apiVersion } from "../env";

/**
 * The IDs of every copy of every event the account $profileId sent: drafts, published documents and
 * versions in a release. Run in the "raw" perspective, which has them all side by side. No server
 * code, so tests run it with groq-js.
 */
export const SENDER_GIGS_QUERY = `*[_type == "event" && submittedBy.profileId == $profileId]._id`;

/**
 * How long each request may take. The daily job gives a run 15 seconds
 * (app/api/cron/daily/route.ts), and a removal makes three requests at most.
 */
export const GIG_SENDERS_TIMEOUT_MS = 3_000;

export type GigSenderStoreConfig = {
  projectId: string;
  dataset: string;
  /** A token that can write: the website's SANITY_API_WRITE_TOKEN. */
  token: string;
  /** The end-to-end tests' stand-in for Sanity's API, a loopback address. */
  apiHost?: string;
};

export function createGigSenderStore(config: GigSenderStoreConfig): GigSenderStore {
  const client = createClient({
    projectId: config.projectId,
    dataset: config.dataset,
    apiVersion,
    useCdn: false,
    perspective: "raw",
    token: config.token,
    timeout: GIG_SENDERS_TIMEOUT_MS,
    // A request that fails is tried again on the job's next run, not within this one's time.
    maxRetries: 0,
    ...(config.apiHost ? { apiHost: config.apiHost, useProjectHostname: false } : {}),
  });

  async function sentBy(profileId: string): Promise<string[]> {
    const ids = await client.fetch<unknown>(SENDER_GIGS_QUERY, { profileId });
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
      throw new Error("Sanity answered with something other than document IDs");
    }
    return ids;
  }

  return {
    async remove(profileId) {
      const ids = await sentBy(profileId);
      if (ids.length === 0) return 0;
      // One transaction: every copy loses it, or none does. Sanity answers once queries see the
      // change. A version in a scheduled release can't be changed until the release is published or
      // unscheduled, so the whole transaction fails until then, and the next run tries again.
      const transaction = client.transaction();
      for (const id of ids) transaction.patch(id, (patch) => patch.unset(["submittedBy"]));
      await transaction.commit();
      // A draft an editor made of the published event meanwhile still has it: the next run takes
      // it off.
      if ((await sentBy(profileId)).length > 0) {
        throw new Error("an event they sent changed meanwhile and still names them");
      }
      return ids.length;
    },
  };
}
