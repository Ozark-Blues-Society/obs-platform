import { expect, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SubscriberStatus } from "../../lib/mailerlite/fake-api";

// The end-to-end tests' view of the MailerLite stand-in (e2e/support/mailerlite-stand-in.mts),
// which Playwright starts and the app talks to instead of MailerLite (playwright.config.ts), and of
// what the app's MailerLite sync records about the tests' members.

/** The stand-in's address: MAILERLITE_STAND_IN_PORT, or E2E_PORT + 500 as in playwright.config.ts. */
export const MAILERLITE_STAND_IN_URL = `http://127.0.0.1:${
  process.env.MAILERLITE_STAND_IN_PORT ?? Number(process.env.E2E_PORT ?? 3000) + 500
}`;

/** A subscriber as the stand-in has them. */
export type StandInSubscriber = {
  status: SubscriberStatus;
  /** The names of their groups, sorted. */
  groups: string[];
  /** How many times MailerLite would have emailed them a link to confirm their address. */
  confirmationEmails: number;
};

/** The subscriber with this address in the stand-in, or null. */
export async function standInSubscriber(
  request: APIRequestContext,
  email: string,
): Promise<StandInSubscriber | null> {
  const response = await request.get(`${MAILERLITE_STAND_IN_URL}/stand-in/subscriber`, {
    params: { email },
  });
  if (response.status() === 404) return null;
  expect(response.status()).toBe(200);
  return (await response.json()) as StandInSubscriber;
}

/** Puts a subscriber in the stand-in, as MailerLite would have them before the test. */
export async function putStandInSubscriber(
  request: APIRequestContext,
  email: string,
  subscriber: { status: SubscriberStatus; groups: string[] },
) {
  const response = await request.put(`${MAILERLITE_STAND_IN_URL}/stand-in/subscriber`, {
    params: { email },
    data: subscriber,
  });
  expect(response.status()).toBe(200);
}

/** Makes the stand-in answer the next request about this address with an error. */
export async function failStandInOnce(request: APIRequestContext, email: string, status = 500) {
  const response = await request.post(`${MAILERLITE_STAND_IN_URL}/stand-in/fail`, {
    params: { email },
    data: { status },
  });
  expect(response.status()).toBe(200);
}

/**
 * Profile ids per request: the local stack's API gateway refuses a URL longer than about 8 KB
 * (414), and each id takes 37 characters of it.
 */
const IDS_PER_REQUEST = 100;

/** `ids` in slices of at most IDS_PER_REQUEST. */
function inSlices(ids: readonly string[]): string[][] {
  const slices: string[][] = [];
  for (let start = 0; start < ids.length; start += IDS_PER_REQUEST) {
    slices.push(ids.slice(start, start + IDS_PER_REQUEST));
  }
  return slices;
}

/**
 * Deletes what the app's MailerLite sync recorded (mailerlite_subscribers) about a spec's members,
 * after deleting the members. A change server code makes to a membership syncs the member, to the
 * stand-in in these tests, and the record of it outlives the profile (profile_id isn't a foreign
 * key, so a later full sync can still take the subscriber out of the member groups).
 *
 * `profileIds`: the members this worker made, whose records go by profile id (a record a sync took
 * but never finished has no address). `addressPrefix`: the spec's, for earlier runs' members,
 * deleted already. Only the records whose profile is gone go by address: tests in other workers
 * may still be using theirs.
 */
export async function deleteMailerLiteRecords(
  admin: SupabaseClient,
  { profileIds, addressPrefix }: { profileIds: readonly string[]; addressPrefix: string },
) {
  for (const ids of inSlices(profileIds)) {
    const { error } = await admin.from("mailerlite_subscribers").delete().in("profile_id", ids);
    expect(error, "deleting the members' MailerLite records").toBeNull();
  }
  // At most 1000 rows (max_rows in supabase/config.jsonc); any more go at the next clean-up.
  const { data, error } = await admin
    .from("mailerlite_subscribers")
    .select("profile_id")
    .like("email", `${addressPrefix}%`);
  expect(error, "reading the MailerLite records by address").toBeNull();
  const recorded: string[] = (data ?? []).map(({ profile_id }) => profile_id);
  for (const ids of inSlices(recorded)) {
    const { data: profiles, error: profilesError } = await admin
      .from("profiles")
      .select("id")
      .in("id", ids);
    expect(profilesError, "reading the recorded members' profiles").toBeNull();
    const live = new Set((profiles ?? []).map(({ id }) => id));
    const gone = ids.filter((id) => !live.has(id));
    if (gone.length === 0) continue;
    const { error: deleteError } = await admin
      .from("mailerlite_subscribers")
      .delete()
      .in("profile_id", gone);
    expect(deleteError, "deleting earlier runs' MailerLite records").toBeNull();
  }
}
