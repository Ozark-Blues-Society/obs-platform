// The Zeffy client for what the site reads from Zeffy to show people: the event pages' ticket prices
// (backlog Z-3, lib/zeffy/ticket-prices.ts) and My tickets on My Account (Z-5, lib/zeffy/my-tickets.ts).
// Zeffy has no test mode, so the end-to-end tests point these at a stand-in (lib/zeffy/stand-in.ts).
import "server-only";
import { serverEnv } from "@/lib/env/server";
import {
  createZeffyClient,
  getZeffyClient,
  type ZeffyClient,
  type ZeffyClientOptions,
} from "./client";
import { standInApiUrl, ZEFFY_STAND_IN_KEY } from "./stand-in";

/**
 * This environment's Zeffy client (ZEFFY_API_KEY), or in the end-to-end tests their stand-in's
 * (ZEFFY_API_URL_STAND_IN), which wins, so the tests never reach Zeffy. Null without either. For
 * reading only: the stand-in answers GET requests alone.
 */
export function getZeffyReadClient(
  options: Pick<ZeffyClientOptions, "deadline"> = {},
): ZeffyClient | null {
  const { ZEFFY_API_URL_STAND_IN: standIn } = serverEnv("ZEFFY_API_URL_STAND_IN");
  if (standIn) {
    return createZeffyClient({
      ...options,
      apiKey: ZEFFY_STAND_IN_KEY,
      apiUrl: standInApiUrl(standIn),
    });
  }
  return getZeffyClient(options);
}
