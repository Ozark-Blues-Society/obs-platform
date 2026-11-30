// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { recurringMembershipPayment } from "./fixtures";
import { paymentReference, ZEFFY_TEST_WEBHOOK_SECRET, zeffyEvent } from "./webhook-fixtures";
import { ZEFFY_SPEC_SNAPSHOT } from "./schemas";
import { handleZeffyWebhook, MAX_BODY_BYTES, type WebhookDeps } from "./webhook";
import { zeffySignatureHeader } from "./webhook-signature";

const NOW_MS = 1_795_990_851_000;
const EVENT = zeffyEvent("payment.completed", recurringMembershipPayment);

function setup(overrides: Partial<WebhookDeps> = {}) {
  const saved: { id: string; type: string; payload: unknown }[] = [];
  const scheduled: (() => Promise<void>)[] = [];
  const processEvents = vi.fn(async () => {});
  const deps: WebhookDeps = {
    secret: ZEFFY_TEST_WEBHOOK_SECRET,
    saveEvent: async (event) => {
      const known = saved.some((each) => each.id === event.id);
      if (!known) saved.push(event);
      return !known;
    },
    afterResponse: (task) => scheduled.push(task),
    processEvents,
    now: () => NOW_MS,
    ...overrides,
  };
  return { deps, saved, scheduled, processEvents };
}

/** A delivery as Zeffy makes it, signed `signedAt` seconds (default: now). */
function delivery(
  body: string,
  { signedAt = NOW_MS / 1000, header }: { signedAt?: number; header?: string | null } = {},
) {
  const headers = new Headers({ "content-type": "application/json" });
  const signature =
    header === undefined ? zeffySignatureHeader(body, ZEFFY_TEST_WEBHOOK_SECRET, signedAt) : header;
  if (signature !== null) headers.set("zeffy-signature", signature);
  return new Request("http://localhost/api/zeffy/webhook", { method: "POST", headers, body });
}

describe("handleZeffyWebhook", () => {
  it("stores a signed event by its id, answers 200 at once and processes it afterwards", async () => {
    const { deps, saved, scheduled, processEvents } = setup();
    const body = JSON.stringify(EVENT);

    const response = await handleZeffyWebhook(delivery(body), deps);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, duplicate: false });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(saved).toEqual([{ id: EVENT.id, type: "payment.completed", payload: EVENT }]);
    // Nothing is processed before the answer...
    expect(processEvents).not.toHaveBeenCalled();
    // ...and the processing runs once the answer has gone.
    expect(scheduled).toHaveLength(1);
    await scheduled[0]();
    expect(processEvents).toHaveBeenCalledOnce();
  });

  it("recognizes a retry by the event's id, re-signed by Zeffy, and stores nothing twice", async () => {
    const { deps, saved, scheduled } = setup();
    const body = JSON.stringify(EVENT);
    await handleZeffyWebhook(delivery(body), deps);

    const retry = await handleZeffyWebhook(delivery(body, { signedAt: NOW_MS / 1000 - 90 }), deps);

    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ received: true, duplicate: true });
    expect(saved).toHaveLength(1);
    // A retry may come because processing failed, so the stored events are processed again.
    expect(scheduled).toHaveLength(2);
  });

  it("stores events that carry only a payment's id, and kinds it doesn't act on", async () => {
    const { deps, saved } = setup();
    for (const event of [
      zeffyEvent("payment.updated", paymentReference(recurringMembershipPayment.id), 2),
      zeffyEvent("contact.created", { id: "c1", object: "contact" }, 3),
    ]) {
      const response = await handleZeffyWebhook(delivery(JSON.stringify(event)), deps);
      expect(response.status).toBe(200);
    }
    expect(saved.map((event) => event.type)).toEqual(["payment.updated", "contact.created"]);
  });

  it("checks the signature over the raw bytes, whatever characters they hold", async () => {
    const { deps, saved } = setup();
    const body = JSON.stringify({
      ...EVENT,
      data: {
        ...recurringMembershipPayment,
        buyer: { ...recurringMembershipPayment.buyer, first_name: "Zoë" },
      },
    });
    const response = await handleZeffyWebhook(delivery(body), deps);
    expect(response.status).toBe(200);
    expect(saved).toHaveLength(1);
  });

  it("is off, with 503, while ZEFFY_WEBHOOK_SECRET isn't set", async () => {
    for (const secret of [undefined, ""]) {
      const { deps, saved, scheduled } = setup({ secret });
      const response = await handleZeffyWebhook(delivery(JSON.stringify(EVENT)), deps);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: "The Zeffy webhook is off: ZEFFY_WEBHOOK_SECRET isn't set.",
      });
      expect(saved).toEqual([]);
      expect(scheduled).toEqual([]);
    }
  });

  it("refuses, with 400, a delivery that isn't signed, or signed wrong, or too long ago", async () => {
    const body = JSON.stringify(EVENT);
    const cases = [
      delivery(body, { header: null }),
      delivery(body, { header: "t=1,v1=nonsense" }),
      delivery(body, { header: zeffySignatureHeader(body, "whsec_another-secret", NOW_MS / 1000) }),
      delivery(body, { signedAt: NOW_MS / 1000 - 301 }),
      delivery(body, { signedAt: NOW_MS / 1000 + 301 }),
      new Request("http://localhost/api/zeffy/webhook", {
        method: "POST",
        headers: {
          "zeffy-signature": zeffySignatureHeader(body, ZEFFY_TEST_WEBHOOK_SECRET, NOW_MS / 1000),
        },
        body: body.replace("succeeded", "succeedeD"),
      }),
    ];
    for (const request of cases) {
      const { deps, saved, scheduled } = setup();
      const response = await handleZeffyWebhook(request, deps);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Invalid signature." });
      expect(saved).toEqual([]);
      expect(scheduled).toEqual([]);
    }
  });

  it("refuses, with 400, a signed body that isn't a Zeffy event", async () => {
    for (const body of [
      "not json",
      JSON.stringify([EVENT]),
      JSON.stringify({ type: "payment.completed", data: {} }),
      JSON.stringify({ id: "", type: "payment.completed", data: {} }),
      JSON.stringify({ id: "x".repeat(65), type: "payment.completed", data: {} }),
      JSON.stringify({ id: "e1", data: {} }),
    ]) {
      const { deps, saved } = setup();
      const response = await handleZeffyWebhook(delivery(body), deps);
      expect(response.status, body).toBe(400);
      expect(await response.json()).toEqual({ error: "Not a Zeffy event." });
      expect(saved).toEqual([]);
    }
    const { deps } = setup();
    const notUtf8 = new Uint8Array([0x7b, 0xff, 0x7d]);
    const response = await handleZeffyWebhook(
      new Request("http://localhost/api/zeffy/webhook", {
        method: "POST",
        headers: {
          "zeffy-signature": zeffySignatureHeader(
            notUtf8,
            ZEFFY_TEST_WEBHOOK_SECRET,
            NOW_MS / 1000,
          ),
        },
        body: notUtf8,
      }),
      deps,
    );
    expect(response.status).toBe(400);
  });

  it("refuses, with 413, a body bigger than any event", async () => {
    const { deps, saved } = setup();
    const body = JSON.stringify({ ...EVENT, padding: "x".repeat(MAX_BODY_BYTES) });
    const response = await handleZeffyWebhook(delivery(body), deps);
    expect(response.status).toBe(413);
    expect(saved).toEqual([]);
  });

  it("answers 500, so Zeffy retries, when the event can't be stored", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, scheduled } = setup({
      saveEvent: async () => {
        throw new Error("Storing the Zeffy event: 08006 connection lost");
      },
    });
    const response = await handleZeffyWebhook(delivery(JSON.stringify(EVENT)), deps);
    expect(response.status).toBe(500);
    expect(scheduled).toEqual([]);
    expect(errors).toHaveBeenCalledWith(
      `Storing Zeffy event ${EVENT.id} failed:`,
      "Storing the Zeffy event: 08006 connection lost",
    );
    errors.mockRestore();
  });
});

describe("the webhook fixtures", () => {
  const spec = JSON.parse(
    readFileSync(new URL(`../../${ZEFFY_SPEC_SNAPSHOT}`, import.meta.url), "utf8"),
  ) as {
    webhooks: Record<
      string,
      { post: { requestBody: { content: Record<string, { schema: { $ref: string } }> } } }
    >;
    components: {
      schemas: Record<
        string,
        { required: string[]; properties: Record<string, { enum?: string[] }> }
      >;
    };
  };

  it.each([
    ["payment.completed", recurringMembershipPayment],
    ["payment.created", recurringMembershipPayment],
    ["payment.updated", paymentReference(recurringMembershipPayment.id)],
    ["payment.deleted", paymentReference(recurringMembershipPayment.id)],
  ])("build %s the way the spec snapshot describes it", (type, data) => {
    const ref = spec.webhooks[type].post.requestBody.content["application/json"].schema.$ref;
    const schema = spec.components.schemas[ref.split("/").pop()!];
    const event = zeffyEvent(type, data);
    expect(Object.keys(event).sort()).toEqual([...schema.required].sort());
    expect(schema.properties.type.enum).toEqual([type]);
  });

  it("build a payment reference the way the snapshot describes it", () => {
    const reference = spec.components.schemas.PaymentResourceReference;
    expect(Object.keys(paymentReference("p1")).sort()).toEqual([...reference.required].sort());
    expect(reference.properties.object.enum).toEqual(["payment"]);
  });
});
