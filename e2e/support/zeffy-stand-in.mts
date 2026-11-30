/**
 * A stand-in for Zeffy's API for end-to-end tests: Zeffy has no test mode, and tests must never
 * reach it (decision 0007). Playwright starts this server (playwright.config.ts) and gives the app
 * its address in ZEFFY_API_URL_STAND_IN. Only what the site reads from Zeffy to show people asks it,
 * with a made-up key (lib/zeffy/stand-in.ts, lib/zeffy/read-client.ts): the event pages' ticket
 * prices and My tickets on My Account. The rest of the site runs without Zeffy in the tests.
 *
 * It answers as Zeffy would, and 401 without the key:
 * - GET /api/v1/campaigns/{id}, from ../fixtures/zeffy-campaigns.mts: the campaign, 404 for one it
 *   doesn't have, 500 for FAILING_CAMPAIGN_ID.
 * - GET /api/v1/contacts?email=, from the contacts the tests gave it (POST /stand-in/contacts): those
 *   whose primary or secondary address it is, exactly, as Zeffy documents; 500 for an address a test
 *   made fail (POST /stand-in/failing-addresses).
 * - GET /api/v1/payments?contact=: the payments the tests gave it for that contact.
 *
 * The tests read the requests it got from GET /stand-in/requests.
 *
 *   node e2e/support/zeffy-stand-in.mts      (ZEFFY_STAND_IN_PORT, default 3600)
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { zeffyErrors, zeffyList } from "../../lib/zeffy/fixtures.ts";
import type { ZeffyContact, ZeffyPayment } from "../../lib/zeffy/schemas.ts";
import { ZEFFY_STAND_IN_KEY } from "../../lib/zeffy/stand-in.ts";
import { FAILING_CAMPAIGN_ID, ZEFFY_CAMPAIGNS } from "../fixtures/zeffy-campaigns.mts";

const PORT = Number(process.env.ZEFFY_STAND_IN_PORT ?? 3600);

/** The requests the app sent: StandInRequest in ./zeffy.ts. */
const requests: {
  method: string;
  path: string;
  query: Record<string, string>;
  authorized: boolean;
}[] = [];

/** A contact a test gave the stand-in (ZeffyHolding in ./zeffy.ts), by its id. */
const contacts = new Map<
  string,
  { contact: ZeffyContact; secondaryEmails: string[]; payments: ZeffyPayment[] }
>();

/** Addresses whose contact look-ups fail. */
const failingAddresses = new Set<string>();

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** The tests' own requests, which set up what the stand-in holds. */
async function setUp(request: IncomingMessage, response: ServerResponse, path: string) {
  const body = (await readJson(request)) as Record<string, unknown>;
  if (path === "/stand-in/contacts") {
    const contact = body.contact as ZeffyContact;
    contacts.set(contact.id, {
      contact,
      secondaryEmails: (body.secondaryEmails as string[] | undefined) ?? [],
      payments: (body.payments as ZeffyPayment[] | undefined) ?? [],
    });
    return send(response, 201, { ok: true });
  }
  failingAddresses.add(String(body.email));
  return send(response, 201, { ok: true });
}

function answerApi(response: ServerResponse, method: string, url: URL) {
  if (method !== "GET") {
    return send(response, 404, { message: `The stand-in doesn't serve ${method} ${url.pathname}` });
  }
  if (url.pathname === "/api/v1/contacts") {
    const email = url.searchParams.get("email");
    if (email !== null && failingAddresses.has(email)) {
      return send(response, 500, zeffyErrors.internalError);
    }
    const found = [...contacts.values()].filter(
      ({ contact, secondaryEmails }) =>
        email === null || contact.email === email || secondaryEmails.includes(email),
    );
    return send(response, 200, zeffyList(found.map(({ contact }) => contact)));
  }
  if (url.pathname === "/api/v1/payments") {
    const contact = url.searchParams.get("contact");
    const payments = [...contacts.values()]
      .filter((each) => contact === null || each.contact.id === contact)
      .flatMap((each) => each.payments);
    return send(response, 200, zeffyList(payments));
  }
  const id = /^\/api\/v1\/campaigns\/([^/]+)$/.exec(url.pathname)?.[1];
  if (!id) {
    return send(response, 404, { message: `The stand-in doesn't serve ${method} ${url.pathname}` });
  }
  if (id === FAILING_CAMPAIGN_ID) return send(response, 500, zeffyErrors.internalError);
  const campaign = Object.values(ZEFFY_CAMPAIGNS).find((each) => each.id === id);
  return campaign
    ? send(response, 200, campaign)
    : send(response, 404, zeffyErrors.resourceNotFound);
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const method = request.method ?? "GET";
  if (url.pathname === "/health") return send(response, 200, { ok: true });
  if (url.pathname === "/stand-in/requests") return send(response, 200, requests);
  if (
    method === "POST" &&
    (url.pathname === "/stand-in/contacts" || url.pathname === "/stand-in/failing-addresses")
  ) {
    setUp(request, response, url.pathname).catch((error: unknown) =>
      send(response, 400, { message: String(error) }),
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    const authorized = request.headers.authorization === `Bearer ${ZEFFY_STAND_IN_KEY}`;
    requests.push({
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      authorized,
    });
    if (!authorized) return send(response, 401, zeffyErrors.invalidApiKey);
    return answerApi(response, method, url);
  }

  send(response, 404, { message: `The stand-in doesn't serve ${url.pathname}` });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Zeffy stand-in listening on http://127.0.0.1:${PORT}`);
});
