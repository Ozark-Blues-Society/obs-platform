// @vitest-environment node
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { recurringMembershipPayment } from "./fixtures";
import { ZEFFY_TEST_WEBHOOK_SECRET, zeffyEvent } from "./webhook-fixtures";
import {
  SIGNATURE_TOLERANCE_SECONDS,
  verifyZeffySignature,
  zeffySignatureHeader,
} from "./webhook-signature";

const SECRET = ZEFFY_TEST_WEBHOOK_SECRET;
const NOW = 1_795_990_851;
const BODY = JSON.stringify(zeffyEvent("payment.completed", recurringMembershipPayment));

/** Zeffy's own recipe, from the snapshot's Node.js example. */
function zeffysSignature(body: string, secret: string, t: number) {
  return createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
}

describe("zeffySignatureHeader", () => {
  it("signs the way Zeffy's documentation says: t=<seconds>,v1=<hex HMAC of t.body>", () => {
    expect(zeffySignatureHeader(BODY, SECRET, NOW)).toBe(
      `t=${NOW},v1=${zeffysSignature(BODY, SECRET, NOW)}`,
    );
  });

  it("signs the bytes, so a body with any characters signs the same as text or as bytes", () => {
    const body = JSON.stringify({ id: "e1", type: "payment.completed", data: { name: "Zoë" } });
    expect(zeffySignatureHeader(new TextEncoder().encode(body), SECRET, NOW)).toBe(
      zeffySignatureHeader(body, SECRET, NOW),
    );
  });
});

describe("verifyZeffySignature", () => {
  const valid = zeffySignatureHeader(BODY, SECRET, NOW);

  it("accepts a delivery Zeffy signed", () => {
    expect(verifyZeffySignature(BODY, valid, SECRET, NOW)).toEqual({ ok: true, timestamp: NOW });
    expect(verifyZeffySignature(new TextEncoder().encode(BODY), valid, SECRET, NOW + 30)).toEqual({
      ok: true,
      timestamp: NOW,
    });
  });

  it("accepts it up to five minutes after it was signed, and refuses it after that", () => {
    const tolerance = SIGNATURE_TOLERANCE_SECONDS;
    expect(tolerance).toBe(300);
    expect(verifyZeffySignature(BODY, valid, SECRET, NOW + tolerance).ok).toBe(true);
    expect(verifyZeffySignature(BODY, valid, SECRET, NOW + tolerance + 1)).toEqual({
      ok: false,
      reason: "stale",
    });
  });

  it("refuses one signed more than five minutes in the future", () => {
    expect(verifyZeffySignature(BODY, valid, SECRET, NOW - 300).ok).toBe(true);
    expect(verifyZeffySignature(BODY, valid, SECRET, NOW - 301)).toEqual({
      ok: false,
      reason: "stale",
    });
  });

  it("refuses a body changed after signing, even by one character", () => {
    const tampered = BODY.replace('"amount":3000', '"amount":3001');
    expect(tampered).not.toBe(BODY);
    expect(verifyZeffySignature(tampered, valid, SECRET, NOW)).toEqual({
      ok: false,
      reason: "mismatch",
    });
    expect(verifyZeffySignature(`${BODY} `, valid, SECRET, NOW).ok).toBe(false);
  });

  it("refuses a signature made with another secret", () => {
    const forged = zeffySignatureHeader(BODY, "whsec_someone-elses", NOW);
    expect(verifyZeffySignature(BODY, forged, SECRET, NOW)).toEqual({
      ok: false,
      reason: "mismatch",
    });
  });

  it("refuses a signature replayed with a new timestamp", () => {
    const v1 = zeffysSignature(BODY, SECRET, NOW);
    expect(verifyZeffySignature(BODY, `t=${NOW + 60},v1=${v1}`, SECRET, NOW + 60)).toEqual({
      ok: false,
      reason: "mismatch",
    });
  });

  it("refuses a missing header", () => {
    for (const header of [null, "", "   "]) {
      expect(verifyZeffySignature(BODY, header, SECRET, NOW)).toEqual({
        ok: false,
        reason: "missing",
      });
    }
  });

  it("refuses a malformed header", () => {
    const v1 = zeffysSignature(BODY, SECRET, NOW);
    for (const header of [
      v1,
      `v1=${v1}`,
      `t=${NOW}`,
      `t=${NOW},v1=`,
      `t=${NOW},v1=${v1.slice(2)}`,
      `t=${NOW},v1=${v1}zz`,
      `t=${NOW},v1=${"g".repeat(64)}`,
      `t=soon,v1=${v1}`,
      `t=-${NOW},v1=${v1}`,
      `t=${NOW}.5,v1=${v1}`,
      `t=${NOW},t=${NOW},v1=${v1}`,
      `t=${NOW};v1=${v1}`,
    ]) {
      expect(verifyZeffySignature(BODY, header, SECRET, NOW), header).toEqual({
        ok: false,
        reason: "malformed",
      });
    }
  });

  it("takes either case of hex, spaces around the parts, and their order", () => {
    const v1 = zeffysSignature(BODY, SECRET, NOW);
    for (const header of [
      `t=${NOW},v1=${v1.toUpperCase()}`,
      ` t=${NOW} , v1=${v1} `,
      `v1=${v1},t=${NOW}`,
    ]) {
      expect(verifyZeffySignature(BODY, header, SECRET, NOW).ok, header).toBe(true);
    }
  });

  it("accepts a header with several signatures when one matches, as during a secret change", () => {
    const other = zeffysSignature(BODY, "whsec_the-old-one", NOW);
    const v1 = zeffysSignature(BODY, SECRET, NOW);
    expect(verifyZeffySignature(BODY, `t=${NOW},v1=${other},v1=${v1}`, SECRET, NOW).ok).toBe(true);
    expect(verifyZeffySignature(BODY, `t=${NOW},v1=${other},v1=${other}`, SECRET, NOW)).toEqual({
      ok: false,
      reason: "mismatch",
    });
  });

  it("ignores schemes it doesn't know, but needs a v1", () => {
    const v1 = zeffysSignature(BODY, SECRET, NOW);
    expect(verifyZeffySignature(BODY, `t=${NOW},v0=abc,v1=${v1}`, SECRET, NOW).ok).toBe(true);
    expect(verifyZeffySignature(BODY, `t=${NOW},v0=${v1}`, SECRET, NOW)).toEqual({
      ok: false,
      reason: "malformed",
    });
  });
});
