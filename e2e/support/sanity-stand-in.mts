/**
 * A stand-in for Sanity's API for end-to-end tests: CI has no Sanity project, so Playwright starts
 * this server (playwright.config.ts) and the app reads content from it instead
 * (SANITY_API_HOST_STAND_IN, see sanity/live.ts). It answers GROQ queries with groq-js, Sanity's
 * own query engine, over the documents in ../fixtures/sanity-content.mts and
 * ../fixtures/sanity-events.mts, so the app's real queries run, members-only gating included.
 *
 * It behaves like a private dataset (decision 0001): a query without a token gets an empty
 * dataset, with status 200, as Sanity does. Draft perspectives show drafts in place of the
 * published documents, as Sanity's do.
 *
 * It takes writes too, as member gig submissions and the daily job make them (decisions 0003 and
 * 0034): mutations (create, createIfNotExists, createOrReplace, delete, and patches that unset
 * fields, each transaction all or nothing) and image uploads, with the write token only, as a
 * Viewer token can't write. What's written stays in memory until the stand-in stops, and queries
 * see it.
 *
 * Tests can also count the queries it has had and stop it answering some (/stand-in/queries and
 * /stand-in/held, countQueries() and holdAnswers() in ./sanity.ts).
 *
 *   node e2e/support/sanity-stand-in.mts      (SANITY_STAND_IN_PORT, default 3400)
 *
 * with E2E_CLOCK_ANCHOR set, the time the fixtures take their dates from (../fixtures/clock.mts):
 * the same value as the tests that use this stand-in, which playwright.config.ts gives both.
 */
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { evaluate, parse } from "groq-js";
import { DOCUMENTS as CONTENT } from "../fixtures/sanity-content.mts";
import { EVENT_DOCUMENTS } from "../fixtures/sanity-events.mts";

const PORT = Number(process.env.SANITY_STAND_IN_PORT ?? 3400);
const TOKEN = process.env.SANITY_API_READ_TOKEN ?? "e2e-stand-in-token";
const WRITE_TOKEN = process.env.SANITY_API_WRITE_TOKEN ?? "e2e-stand-in-write-token";

type Doc = { _id: string; [key: string]: unknown };

const DOCUMENTS: Doc[] = [...CONTENT, ...EVENT_DOCUMENTS];

/** The parameters of every query so far, as JSON. */
const queries: string[] = [];
/** Queries with one of these texts in their parameters get no answer. */
const held = new Set<string>();

/** The image types the upload endpoint takes, with the extension Sanity gives each. */
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

class MutationError extends Error {
  // A plain field: Node runs this file by stripping its types, which leaves no parameter properties.
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Applies a transaction's mutations to a copy of the documents, and returns the copy with the
 * results, or throws a MutationError and leaves the documents as they were.
 */
function applyMutations(documents: Doc[], mutations: unknown[]) {
  const next = [...documents];
  const results: { id: string; operation: string; document?: Doc }[] = [];
  const now = new Date().toISOString();
  const index = (id: string) => next.findIndex((doc) => doc._id === id);
  const stamped = (doc: Doc, existing?: Doc): Doc => ({
    ...doc,
    _createdAt: existing?._createdAt ?? now,
    _updatedAt: now,
    _rev: randomUUID(),
  });
  for (const mutation of mutations) {
    const [operation, body] = Object.entries((mutation ?? {}) as Record<string, unknown>)[0] ?? [];
    const doc = (body ?? {}) as Doc;
    if (operation === "create" || operation === "createIfNotExists") {
      const id = typeof doc._id === "string" ? doc._id : randomUUID();
      if (typeof doc._type !== "string") throw new MutationError(400, `${id} has no _type`);
      const at = index(id);
      if (at >= 0) {
        if (operation === "create") {
          throw new MutationError(409, `Document by ID "${id}" already exists`);
        }
        results.push({ id, operation: "none" });
        continue;
      }
      const created = stamped({ ...doc, _id: id });
      next.push(created);
      results.push({ id, operation: "create", document: created });
    } else if (operation === "createOrReplace") {
      if (typeof doc._id !== "string" || typeof doc._type !== "string") {
        throw new MutationError(400, "createOrReplace needs an _id and a _type");
      }
      const at = index(doc._id);
      const replaced = stamped(doc, at >= 0 ? next[at] : undefined);
      if (at >= 0) next[at] = replaced;
      else next.push(replaced);
      results.push({ id: doc._id, operation: at >= 0 ? "update" : "create", document: replaced });
    } else if (operation === "delete") {
      const id = (body as { id?: unknown } | undefined)?.id;
      if (typeof id !== "string") throw new MutationError(400, "delete needs an id");
      const at = index(id);
      if (at >= 0) next.splice(at, 1);
      results.push({ id, operation: "delete" });
    } else if (operation === "patch") {
      // Only what the website sends: unset of top-level fields (sanity/content/gig-senders.ts).
      const { id, unset, ...rest } = (body ?? {}) as { id?: unknown; unset?: unknown };
      if (typeof id !== "string") throw new MutationError(400, "patch needs an id");
      const fields = Array.isArray(unset) ? unset : [];
      if (
        Object.keys(rest).length > 0 ||
        fields.length === 0 ||
        !fields.every((field) => typeof field === "string" && /^[A-Za-z_]\w*$/.test(field))
      ) {
        throw new MutationError(400, "The stand-in only takes patches that unset top-level fields");
      }
      const at = index(id);
      if (at < 0) throw new MutationError(409, `Document by ID "${id}" doesn't exist`);
      const patched: Doc = { ...next[at] };
      for (const field of fields as string[]) delete patched[field];
      next[at] = stamped(patched, next[at]);
      results.push({ id, operation: "update", document: next[at] });
    } else {
      throw new MutationError(400, `The stand-in doesn't take ${String(operation)} mutations`);
    }
  }
  return { next, results };
}

/** The documents a query can see, for this perspective and token. */
function datasetFor(perspective: string, authorized: boolean): Doc[] {
  if (!authorized) return [];
  const published = DOCUMENTS.filter((doc) => !doc._id.startsWith("drafts."));
  if (perspective === "published") return published;
  if (perspective === "raw") return DOCUMENTS;
  // "drafts" (and releases): a draft takes its published document's place, under its id.
  const drafts = DOCUMENTS.filter((doc) => doc._id.startsWith("drafts."));
  const drafted = new Set(drafts.map((doc) => doc._id.slice("drafts.".length)));
  return [
    ...published.filter((doc) => !drafted.has(doc._id)),
    ...drafts.map((doc) => ({
      ...doc,
      _id: doc._id.slice("drafts.".length),
      _originalId: doc._id,
    })),
  ];
}

async function readBytes(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function readBody(request: IncomingMessage): Promise<string> {
  return (await readBytes(request)).toString();
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  // The browser's live-content connection comes from the site's origin.
  response.setHeader("access-control-allow-origin", request.headers.origin ?? "*");
  response.setHeader("access-control-allow-credentials", "true");
  response.setHeader("access-control-allow-headers", "authorization, content-type");
  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }
  const url = new URL(request.url ?? "/", "http://127.0.0.1");

  if (url.pathname === "/health") return send(response, 200, { ok: true });

  const about = url.searchParams.get("about") ?? "";
  if (url.pathname === "/stand-in/queries") {
    return send(response, 200, { count: queries.filter((sent) => sent.includes(about)).length });
  }
  if (url.pathname === "/stand-in/held" && about) {
    if (request.method === "DELETE") held.delete(about);
    else held.add(about);
    return send(response, 200, { held: [...held] });
  }

  if (/^\/v[\w-]+\/data\/query\/[\w-]+$/.test(url.pathname)) {
    let query = url.searchParams.get("query") ?? "";
    const params: Record<string, unknown> = {};
    for (const [key, value] of url.searchParams) {
      if (key.startsWith("$")) params[key.slice(1)] = JSON.parse(value);
    }
    if (request.method === "POST") {
      const sent = JSON.parse((await readBody(request)) || "{}") as {
        query?: string;
        params?: Record<string, unknown>;
      };
      query = sent.query ?? query;
      Object.assign(params, sent.params);
    }
    const asked = JSON.stringify(params);
    queries.push(asked);
    if ([...held].some((text) => asked.includes(text))) return;
    const perspective = url.searchParams.get("perspective") ?? "published";
    // A token that can write can read too, as an Editor token can.
    const authorized = [`Bearer ${TOKEN}`, `Bearer ${WRITE_TOKEN}`].includes(
      request.headers.authorization ?? "",
    );
    try {
      const value = await evaluate(parse(query), {
        dataset: datasetFor(perspective, authorized),
        params,
      });
      return send(response, 200, { query, result: await value.get(), ms: 1, syncTags: ["s1:e2e"] });
    } catch (error) {
      return send(response, 400, { error: { description: String(error) } });
    }
  }

  const writes = request.method === "POST";
  const mutate = writes && /^\/v[\w-]+\/data\/mutate\/[\w-]+$/.test(url.pathname);
  const upload = writes && /^\/v[\w-]+\/assets\/images\/[\w-]+$/.test(url.pathname);
  if ((mutate || upload) && request.headers.authorization !== `Bearer ${WRITE_TOKEN}`) {
    return send(response, 403, {
      error: { description: "The stand-in takes writes with the write token only" },
    });
  }

  if (mutate) {
    let sent: { mutations?: unknown };
    try {
      sent = JSON.parse((await readBody(request)) || "{}") as { mutations?: unknown };
    } catch {
      return send(response, 400, { error: { description: "The body isn't JSON" } });
    }
    if (!Array.isArray(sent.mutations)) {
      return send(response, 400, { error: { description: "No mutations" } });
    }
    try {
      const { next, results } = applyMutations(DOCUMENTS, sent.mutations);
      DOCUMENTS.splice(0, DOCUMENTS.length, ...next);
      const withDocuments = url.searchParams.get("returnDocuments") === "true";
      return send(response, 200, {
        transactionId: randomUUID(),
        results: results.map(({ document, ...result }) =>
          withDocuments ? { ...result, document } : result,
        ),
      });
    } catch (error) {
      if (!(error instanceof MutationError)) throw error;
      return send(response, error.status, { error: { description: error.message } });
    }
  }

  if (upload) {
    const contentType = request.headers["content-type"] ?? "";
    const extension = IMAGE_EXTENSIONS[contentType];
    if (!extension) {
      return send(response, 415, { error: { description: `Not an image type: ${contentType}` } });
    }
    const bytes = await readBytes(request);
    const sha1hash = createHash("sha1").update(bytes).digest("hex");
    // Sanity names an image asset after its bytes, so the same photo twice is one asset. The
    // stand-in doesn't read the image's size, so every one is called 1x1.
    const id = `image-${sha1hash}-1x1-${extension}`;
    const existing = DOCUMENTS.find((doc) => doc._id === id);
    const asset: Doc = existing ?? {
      _id: id,
      _type: "sanity.imageAsset",
      _createdAt: new Date().toISOString(),
      _updatedAt: new Date().toISOString(),
      _rev: randomUUID(),
      originalFilename: url.searchParams.get("filename"),
      mimeType: contentType,
      extension,
      size: bytes.length,
      sha1hash,
      assetId: sha1hash,
      path: `images/e2estandin/development/${sha1hash}-1x1.${extension}`,
      url: `https://cdn.sanity.io/images/e2estandin/development/${sha1hash}-1x1.${extension}`,
      metadata: { dimensions: { width: 1, height: 1, aspectRatio: 1 } },
    };
    if (!existing) DOCUMENTS.push(asset);
    return send(response, 200, { document: asset });
  }

  // Sanity Live's event stream: welcome the browser, then stay quiet.
  if (/^\/v[\w-]+\/data\/live\/events\//.test(url.pathname)) {
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    response.write("event: welcome\ndata: {}\n\n");
    const keepAlive = setInterval(() => response.write(": keep-alive\n\n"), 15_000);
    request.on("close", () => clearInterval(keepAlive));
    return;
  }

  send(response, 404, { error: { description: `The stand-in doesn't serve ${url.pathname}` } });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Sanity stand-in listening on http://127.0.0.1:${PORT}`);
});
