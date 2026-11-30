/**
 * A stand-in for Zeffy's API for end-to-end tests: Zeffy has no test mode, and tests must never
 * reach it (decision 0007). Playwright starts this server (playwright.config.ts) and gives the app
 * its address in ZEFFY_API_URL_STAND_IN. Only the event pages' ticket prices ask it, with a made-up
 * key (lib/zeffy/stand-in.ts): the rest of the site runs without Zeffy in the tests.
 *
 * It answers GET /api/v1/campaigns/{id} as Zeffy would, from ../fixtures/zeffy-campaigns.mts: the
 * campaign, 404 for one it doesn't have, 500 for FAILING_CAMPAIGN_ID, and 401 without the key. The
 * tests read the requests it got from GET /stand-in/requests.
 *
 *   node e2e/support/zeffy-stand-in.mts      (ZEFFY_STAND_IN_PORT, default 3600)
 */
import { createServer, type ServerResponse } from "node:http";
import { zeffyErrors } from "../../lib/zeffy/fixtures.ts";
import { ZEFFY_STAND_IN_KEY } from "../../lib/zeffy/stand-in.ts";
import { FAILING_CAMPAIGN_ID, ZEFFY_CAMPAIGNS } from "../fixtures/zeffy-campaigns.mts";

const PORT = Number(process.env.ZEFFY_STAND_IN_PORT ?? 3600);

/** The requests the app sent: StandInRequest in ./zeffy.ts. */
const requests: { method: string; path: string; authorized: boolean }[] = [];

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/health") return send(response, 200, { ok: true });
  if (url.pathname === "/stand-in/requests") return send(response, 200, requests);

  if (url.pathname.startsWith("/api/")) {
    const method = request.method ?? "GET";
    const authorized = request.headers.authorization === `Bearer ${ZEFFY_STAND_IN_KEY}`;
    requests.push({ method, path: url.pathname, authorized });
    if (!authorized) return send(response, 401, zeffyErrors.invalidApiKey);
    const id = /^\/api\/v1\/campaigns\/([^/]+)$/.exec(url.pathname)?.[1];
    if (method !== "GET" || !id) {
      return send(response, 404, {
        message: `The stand-in doesn't serve ${method} ${url.pathname}`,
      });
    }
    if (id === FAILING_CAMPAIGN_ID) return send(response, 500, zeffyErrors.internalError);
    const campaign = Object.values(ZEFFY_CAMPAIGNS).find((each) => each.id === id);
    return campaign
      ? send(response, 200, campaign)
      : send(response, 404, zeffyErrors.resourceNotFound);
  }

  send(response, 404, { message: `The stand-in doesn't serve ${url.pathname}` });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Zeffy stand-in listening on http://127.0.0.1:${PORT}`);
});
