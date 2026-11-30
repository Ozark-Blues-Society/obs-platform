import { expect, type APIRequestContext } from "@playwright/test";

// The end-to-end tests' view of the Zeffy stand-in (e2e/support/zeffy-stand-in.mts), which
// Playwright starts and the event pages' ticket prices ask instead of Zeffy (playwright.config.ts).

/** The stand-in's address: ZEFFY_STAND_IN_PORT, or E2E_PORT + 600 as in playwright.config.ts. */
export const ZEFFY_STAND_IN_URL = `http://127.0.0.1:${
  process.env.ZEFFY_STAND_IN_PORT ?? Number(process.env.E2E_PORT ?? 3000) + 600
}`;

/** A request the app sent the stand-in: whether it carried the stand-in's key. */
export type StandInRequest = { method: string; path: string; authorized: boolean };

/** The requests the stand-in got for this campaign, since it started. */
export async function campaignRequests(
  request: APIRequestContext,
  campaignId: string,
): Promise<StandInRequest[]> {
  const response = await request.get(`${ZEFFY_STAND_IN_URL}/stand-in/requests`);
  expect(response.status()).toBe(200);
  const requests = (await response.json()) as StandInRequest[];
  return requests.filter((each) => each.path === `/api/v1/campaigns/${campaignId}`);
}
