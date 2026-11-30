// Zeffy's ids, checked before one goes in a request path (./client.ts) or is saved on an event
// (the event's Zeffy ticket sale, backlog Z-1). No server code: the Content Studio runs this in the
// browser.

/** Zeffy's ids are UUIDs. Anything else could change a request's path. */
export const ZEFFY_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Whether `value` can be a Zeffy id. */
export function isZeffyId(value: unknown): value is string {
  return typeof value === "string" && ZEFFY_ID.test(value);
}
