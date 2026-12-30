// Synthetic Zeffy webhook deliveries for tests (lib/zeffy/fixtures.ts has the payments they carry).
// Zeffy has no test mode, so the webhook is tested with events signed with a made-up secret, never a
// real one (CLAUDE.md, decision 0007). Plain Node imports this file (playwright.config.ts and the
// end-to-end tests), so it imports by relative path, with the extension.
import { artistMembershipPayment } from "./fixtures.ts";
import { syntheticZeffyId } from "./level-mapping.ts";
import type { ZeffyPayment } from "./schemas.ts";

/**
 * The made-up webhook signing secret the tests sign their events with. The end-to-end tests give it
 * to the app as ZEFFY_WEBHOOK_SECRET (playwright.config.ts).
 */
export const ZEFFY_TEST_WEBHOOK_SECRET = "whsec_obs-test-only-not-a-real-secret";

/** A webhook event as Zeffy sends it: the snapshot's PaymentCompletedEvent and the others. */
export interface ZeffyWebhookEvent {
  /** The same on every retry of a delivery. */
  id: string;
  type: string;
  version: number;
  /** ISO 8601. */
  dispatchedAt: string;
  /** The full payment (payment.completed, payment.created) or { id, object } (updated, deleted). */
  data: unknown;
}

/** Event number `n` of `type`, carrying `data`. */
export function zeffyEvent(type: string, data: unknown, n = 1): ZeffyWebhookEvent {
  return {
    id: syntheticZeffyId("event", n),
    type,
    version: 1,
    dispatchedAt: "2026-11-20T17:30:05.000Z",
    data,
  };
}

/** What payment.updated and payment.deleted carry: the payment's id only. */
export function paymentReference(paymentId: string): { id: string; object: "payment" } {
  return { id: paymentId, object: "payment" };
}

/**
 * An Artist's payment that answers the question about the Artist Directory with `answer`; without
 * one, they left it blank, and Zeffy sends the payment without the question.
 */
export function artistAnswering(answer?: string | string[] | boolean): ZeffyPayment {
  const payment = structuredClone(artistMembershipPayment);
  const asked = payment.items[0].questions.pop()!;
  if (answer !== undefined) payment.items[0].questions.push({ ...asked, answer });
  return payment;
}
