// POST /api/zeffy/webhook (backlog M-5, decision 0007): Zeffy's webhook deliveries. Each one is
// checked and stored, and Zeffy gets its answer at once; the events are processed from the store
// afterwards (lib/zeffy/payments.ts), so a slow step never makes Zeffy wait or retry.
//
// The answers:
//   - 503 while ZEFFY_WEBHOOK_SECRET isn't set: the webhook is off. Zeffy keeps retrying for 3
//     days, so deliveries made before the secret is set still arrive once it is.
//   - 413 for a body larger than any payment event, 400 for a missing, malformed, stale or wrong
//     signature (Zeffy's own example answers 400), and 400 for a signed body that isn't an event.
//   - 500 when the event couldn't be stored: Zeffy retries it.
//   - 200 once it's stored, or when it was stored before (a retry, which carries the same event
//     id): { received: true, duplicate }.
//
// The route (app/api/zeffy/webhook/route.ts) passes the real store and next/server's after(); the
// tests pass stand-ins.
import { z } from "zod";
import { verifyZeffySignature } from "./webhook-signature";

/** Far more than a payment event (a few kilobytes); anything bigger isn't from Zeffy. */
export const MAX_BODY_BYTES = 256 * 1024;

/** What every Zeffy event has (the snapshot's *Event schemas): its id is the idempotency key. */
const eventSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.string().min(1).max(64),
  data: z.unknown(),
});

export interface WebhookDeps {
  /** ZEFFY_WEBHOOK_SECRET, or undefined while it isn't set. */
  secret: string | undefined;
  /** Stores the event by its id; false when it was stored before. */
  saveEvent(event: { id: string; type: string; payload: unknown }): Promise<boolean>;
  /** Runs `task` after the answer has gone (next/server's after()). */
  afterResponse(task: () => Promise<void>): void;
  /** Processes the stored events that haven't been processed, this one among them. */
  processEvents(): Promise<void>;
  /** The current time in milliseconds. Defaults to Date.now. */
  now?: () => number;
}

const answer = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

const decoder = new TextDecoder("utf-8", { fatal: true });

export async function handleZeffyWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  if (!deps.secret) {
    return answer(503, { error: "The Zeffy webhook is off: ZEFFY_WEBHOOK_SECRET isn't set." });
  }

  const declared = Number(request.headers.get("content-length"));
  if (declared > MAX_BODY_BYTES) return answer(413, { error: "Too large." });
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.byteLength > MAX_BODY_BYTES) return answer(413, { error: "Too large." });

  const now = (deps.now ?? Date.now)();
  const signature = verifyZeffySignature(
    body,
    request.headers.get("zeffy-signature"),
    deps.secret,
    now / 1000,
  );
  if (!signature.ok) return answer(400, { error: "Invalid signature." });

  let event: z.infer<typeof eventSchema>;
  let payload: unknown;
  try {
    payload = JSON.parse(decoder.decode(body));
    event = eventSchema.parse(payload);
  } catch {
    return answer(400, { error: "Not a Zeffy event." });
  }

  let stored: boolean;
  try {
    stored = await deps.saveEvent({ id: event.id, type: event.type, payload });
  } catch (error) {
    console.error(
      `Storing Zeffy event ${event.id} failed:`,
      error instanceof Error ? error.message : error,
    );
    return answer(500, { error: "The event couldn't be stored. Please retry." });
  }

  // A retry of an event stored before may come because its processing failed: process again.
  deps.afterResponse(() => deps.processEvents());
  return answer(200, { received: true, duplicate: !stored });
}
