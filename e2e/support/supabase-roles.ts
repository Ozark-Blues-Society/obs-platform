import { expect, type APIRequestContext } from "@playwright/test";
import { PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-auth";

type Administrator = { admin: string; password: string };

/** The Data API's headers for the fixture administrator (`admin`, with `password`). */
async function signedInAs(
  request: APIRequestContext,
  { admin, password }: Administrator,
): Promise<Record<string, string>> {
  const signIn = await request.post(`${SUPABASE_URL}/auth/v1/token`, {
    params: { grant_type: "password" },
    headers: { apikey: PUBLISHABLE_KEY },
    data: { email: admin, password },
  });
  expect(signIn.ok(), `signing in ${admin}`).toBe(true);
  const { access_token } = (await signIn.json()) as { access_token: string };
  return { apikey: PUBLISHABLE_KEY, authorization: `Bearer ${access_token}` };
}

async function profileId(
  request: APIRequestContext,
  headers: Record<string, string>,
  email: string,
): Promise<string> {
  const profiles = await request.get(`${SUPABASE_URL}/rest/v1/profiles`, {
    headers,
    params: { select: "id", email: `eq.${email}` },
  });
  const [profile] = (await profiles.json()) as { id: string }[];
  expect(profile, `${email}'s profile`).toBeDefined();
  return profile.id;
}

/**
 * Gives `email` the role `role` through the Data API, signed in as the fixture administrator
 * (`admin`, with `password`), the way the roles screen does.
 */
export async function giveRole(
  request: APIRequestContext,
  administrator: Administrator,
  email: string,
  role: string,
): Promise<void> {
  const headers = await signedInAs(request, administrator);
  const id = await profileId(request, headers, email);

  const grant = await request.post(`${SUPABASE_URL}/rest/v1/user_roles`, {
    headers,
    data: { profile_id: id, role },
  });
  expect(grant.ok(), `giving ${email} the ${role} role`).toBe(true);
}

/**
 * Takes `role` away from `email` through the Data API, signed in as the fixture administrator
 * (`admin`, with `password`), the way the roles screen does. Does nothing when they don't have it.
 */
export async function removeRole(
  request: APIRequestContext,
  administrator: Administrator,
  email: string,
  role: string,
): Promise<void> {
  const headers = await signedInAs(request, administrator);
  const id = await profileId(request, headers, email);

  const removal = await request.delete(`${SUPABASE_URL}/rest/v1/user_roles`, {
    headers,
    params: { profile_id: `eq.${id}`, role: `eq.${role}` },
  });
  expect(removal.ok(), `removing ${email}'s ${role} role`).toBe(true);
}

/**
 * Links `email` to the Sanity venue `venueId` through the Data API, signed in as the fixture
 * administrator, the way the Roles screen's Venue directors section does, but without its check
 * that the venue is published.
 */
export async function linkVenue(
  request: APIRequestContext,
  administrator: Administrator,
  email: string,
  venueId: string,
): Promise<void> {
  const headers = await signedInAs(request, administrator);
  const id = await profileId(request, headers, email);

  const link = await request.post(`${SUPABASE_URL}/rest/v1/venue_directors`, {
    headers,
    data: { profile_id: id, venue_id: venueId },
  });
  expect(link.ok(), `linking ${email} to ${venueId}`).toBe(true);
}

/** Removes every venue `email` directs, through the Data API, signed in as the administrator. */
export async function unlinkVenues(
  request: APIRequestContext,
  administrator: Administrator,
  email: string,
): Promise<void> {
  const headers = await signedInAs(request, administrator);
  const id = await profileId(request, headers, email);

  const removal = await request.delete(`${SUPABASE_URL}/rest/v1/venue_directors`, {
    headers,
    params: { profile_id: `eq.${id}` },
  });
  expect(removal.ok(), `removing ${email}'s venues`).toBe(true);
}
