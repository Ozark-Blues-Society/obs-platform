// The end-to-end tests' stand-in for Zeffy's API (e2e/support/zeffy-stand-in.mts). Zeffy has no test
// mode, and its key never goes on the factory server or in CI (decision 0007), so the tests' app
// server runs without ZEFFY_API_KEY and the site's Zeffy features stay off there. The event pages'
// ticket prices (backlog Z-3, lib/zeffy/ticket-prices.ts) alone ask the stand-in instead, at
// ZEFFY_API_URL_STAND_IN, so the tests can see prices on a page. lib/env takes only a loopback
// address for it, so nothing reaches Zeffy. No server code: the stand-in, in plain Node, imports
// this file too.

/** The made-up key the app sends the stand-in, which refuses a request without it. Not Zeffy's. */
export const ZEFFY_STAND_IN_KEY = "zeffy-e2e-stand-in-key";

/** The stand-in's API, as createZeffyClient's apiUrl, from ZEFFY_API_URL_STAND_IN. */
export function standInApiUrl(host: string): string {
  return `${host}/api/v1/`;
}
