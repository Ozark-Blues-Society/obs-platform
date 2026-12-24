import { expect, type APIRequestContext } from "@playwright/test";
import type { ZeffyContact, ZeffyPayment } from "../../lib/zeffy/schemas";

// The end-to-end tests' view of the Zeffy stand-in (e2e/support/zeffy-stand-in.mts), which
// Playwright starts and the site asks instead of Zeffy for what it reads to show people: the event
// pages' ticket prices and My tickets (playwright.config.ts).

/** The stand-in's address: ZEFFY_STAND_IN_PORT, or E2E_PORT + 600 as in playwright.config.ts. */
export const ZEFFY_STAND_IN_URL = `http://127.0.0.1:${
  process.env.ZEFFY_STAND_IN_PORT ?? Number(process.env.E2E_PORT ?? 3000) + 600
}`;

/** A request the app sent the stand-in: its query, and whether it carried the stand-in's key. */
export type StandInRequest = {
  method: string;
  path: string;
  query: Record<string, string>;
  authorized: boolean;
};

/** Every request the stand-in got since it started. */
export async function standInRequests(request: APIRequestContext): Promise<StandInRequest[]> {
  const response = await request.get(`${ZEFFY_STAND_IN_URL}/stand-in/requests`);
  expect(response.status()).toBe(200);
  return (await response.json()) as StandInRequest[];
}

/** The requests the stand-in got for this campaign, since it started. */
export async function campaignRequests(
  request: APIRequestContext,
  campaignId: string,
): Promise<StandInRequest[]> {
  const requests = await standInRequests(request);
  return requests.filter((each) => each.path === `/api/v1/campaigns/${campaignId}`);
}

/**
 * A contact for the stand-in to hold, with its payments. Zeffy finds a contact by its own address
 * or by one of its secondary addresses, which its API doesn't show.
 */
export type ZeffyHolding = {
  contact: ZeffyContact;
  secondaryEmails?: string[];
  payments: ZeffyPayment[];
};

/** Gives the stand-in a contact and its payments, for the rest of the run. */
export async function holdZeffyContact(
  request: APIRequestContext,
  holding: ZeffyHolding,
): Promise<void> {
  const response = await request.post(`${ZEFFY_STAND_IN_URL}/stand-in/contacts`, {
    data: holding,
  });
  expect(response.status()).toBe(201);
}

/** Makes the stand-in fail (500) every look-up of a contact by this address. */
export async function failZeffyContactLookups(
  request: APIRequestContext,
  email: string,
): Promise<void> {
  const response = await request.post(`${ZEFFY_STAND_IN_URL}/stand-in/failing-addresses`, {
    data: { email },
  });
  expect(response.status()).toBe(201);
}
