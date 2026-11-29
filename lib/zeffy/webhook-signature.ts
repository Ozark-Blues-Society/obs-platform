// Zeffy's webhook signatures (decision 0007; the snapshot's "Webhook signatures" section): every
// delivery carries `Zeffy-Signature: t=<unix seconds>,v1=<hex>`, where v1 is the hex HMAC-SHA256
// of "{t}.{raw body}" keyed with the webhook signing secret (whsec_...). Zeffy signs each retry
// afresh, with a new t.
//
// No server-only import: the end-to-end tests sign their fixtures with zeffySignatureHeader() in
// plain Node, with a made-up secret. Zeffy has no test mode, and its real secret never goes on the
// factory server or in CI (CLAUDE.md).
import { createHmac, timingSafeEqual } from "node:crypto";

/** A delivery signed longer ago than this, or this far in the future, is refused (Zeffy's advice). */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const encoder = new TextEncoder();

function bytes(body: Uint8Array | string): Uint8Array {
  return typeof body === "string" ? encoder.encode(body) : body;
}

function hmac(body: Uint8Array | string, secret: string, timestamp: string): Buffer {
  return createHmac("sha256", secret).update(`${timestamp}.`).update(bytes(body)).digest();
}

/** The Zeffy-Signature header Zeffy would send with `body`, signed at `timestamp` (Unix seconds). */
export function zeffySignatureHeader(
  body: Uint8Array | string,
  secret: string,
  timestamp: number,
): string {
  const t = String(Math.floor(timestamp));
  return `t=${t},v1=${hmac(body, secret, t).toString("hex")}`;
}

export type SignatureCheck =
  | { ok: true; timestamp: number }
  | { ok: false; reason: "missing" | "malformed" | "stale" | "mismatch" };

const TIMESTAMP = /^\d{1,12}$/;
const HEX_SHA256 = /^[0-9a-f]{64}$/i;

/**
 * Whether `header` is a valid Zeffy signature of `body` (the raw bytes, before any JSON parsing)
 * under `secret`, signed within SIGNATURE_TOLERANCE_SECONDS of `nowSeconds`. The comparison takes
 * the same time whatever the signature, so it can't be guessed byte by byte. A header with more
 * than one v1 (as when a secret is being replaced) passes if any of them matches.
 */
export function verifyZeffySignature(
  body: Uint8Array | string,
  header: string | null,
  secret: string,
  nowSeconds: number,
): SignatureCheck {
  if (header === null || header.trim() === "") return { ok: false, reason: "missing" };

  let timestamp: string | undefined;
  const signatures: Buffer[] = [];
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator === -1) return { ok: false, reason: "malformed" };
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t") {
      if (timestamp !== undefined || !TIMESTAMP.test(value)) {
        return { ok: false, reason: "malformed" };
      }
      timestamp = value;
    } else if (key === "v1") {
      if (!HEX_SHA256.test(value)) return { ok: false, reason: "malformed" };
      signatures.push(Buffer.from(value, "hex"));
    }
    // Other schemes Zeffy may add later are ignored, as Stripe-style headers allow.
  }
  if (timestamp === undefined || signatures.length === 0) {
    return { ok: false, reason: "malformed" };
  }
  if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) {
    return { ok: false, reason: "stale" };
  }

  const expected = hmac(body, secret, timestamp);
  // Check every signature, so the time taken doesn't depend on which one matched.
  let matched = false;
  for (const signature of signatures) {
    if (timingSafeEqual(expected, signature)) matched = true;
  }
  return matched ? { ok: true, timestamp: Number(timestamp) } : { ok: false, reason: "mismatch" };
}
