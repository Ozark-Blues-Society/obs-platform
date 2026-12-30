// @vitest-environment node
// Check and cash payments from the members screen (backlog A-1): recording them, and writing them
// to Zeffy through the real client, against a stand-in for Zeffy that answers with M-3's fixtures.
// Zeffy has no test mode, so nothing here connects anywhere: the client gets the stand-in as its
// fetch, and the database is a store in memory.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createZeffyClient } from "./client";
import {
  fixtureLevelMapping,
  membershipCampaign,
  offlineMembershipPayment,
  sponsorCampaign,
  zeffyErrors,
  zeffyList,
} from "./fixtures";
import { parseMembershipPayment } from "./membership";
import {
  GENERATE_TAX_RECEIPT,
  WRITE_LEASE_SECONDS,
  duesCents,
  offlinePaidAt,
  recordOfflinePayment,
  writeOfflinePaymentToZeffy,
  type OfflineMember,
  type OfflinePaymentStore,
  type RecordPayment,
  type RecordResult,
  type StoredOfflinePayment,
} from "./offline-payments";
import { createPaymentRequestSchema, ZEFFY_SPEC_SNAPSHOT } from "./schemas";
import { artistAnswering } from "./webhook-fixtures";

const spec = JSON.parse(
  readFileSync(new URL(`../../${ZEFFY_SPEC_SNAPSHOT}`, import.meta.url), "utf8"),
) as { servers: { url: string }[] };
const API = `${spec.servers[0].url}/api/v1`;

const rateOf = (level: string) => {
  const mapping = fixtureLevelMapping.find((each) => each.level === level);
  if (!mapping) throw new Error(`No rate for ${level}`);
  return { campaignId: mapping.campaignId, rateId: mapping.rateId };
};

/** The member offlineMembershipPayment is for: a Sponsor who paid by cheque (sponsorCampaign). */
const CURTIS: OfflineMember = {
  id: "00000000-0000-4000-8100-000000000031",
  email: offlineMembershipPayment.buyer.email ?? "",
  firstName: "Curtis",
  lastName: "Bell",
  expiresAt: "2027-01-15T18:00:00+00:00",
};

const PAYMENT: StoredOfflinePayment = {
  id: "00000000-0000-4000-8200-0000000000a1",
  kind: "check",
  profileId: CURTIS.id,
  level: "sponsor",
  paidAt: "2026-11-27T18:00:00+00:00",
  createdAt: "2026-11-30T15:00:00+00:00",
  inZeffy: false,
  zeffyPaymentId: null,
  zeffyError: null,
};

/** The database, in memory: one member and their check or cash payment. */
function memoryStore({
  payment = PAYMENT as StoredOfflinePayment | null,
  member = CURTIS as OfflineMember | null,
  rates = [rateOf("sponsor")],
  recorded = [] as string[],
  inZeffy = "recorded" as "recorded" | "already_recorded" | "conflict",
  record = [] as RecordResult[],
  /** Whether this try takes the payment's write (another try holds it when false). */
  claimed = true,
  /** Whether a payment recorded by hand in Zeffy for the member is on the review list. */
  handRecorded = false,
} = {}) {
  const calls = {
    notInZeffy: [] as string[],
    inZeffy: [] as { zeffyPaymentId: string; details: unknown }[],
    record: [] as RecordPayment[],
    member: 0,
    claims: [] as { paymentId: string; at: Date; leaseSeconds: number }[],
  };
  const store: OfflinePaymentStore = {
    member: vi.fn(async () => {
      calls.member += 1;
      return member;
    }),
    record: vi.fn(async (sent) => {
      calls.record.push(sent);
      const next = record.shift();
      if (!next) throw new Error("No answer left for record()");
      return next;
    }),
    claimWrite: vi.fn(async (paymentId, at, leaseSeconds) => {
      calls.claims.push({ paymentId, at, leaseSeconds });
      return claimed;
    }),
    payment: vi.fn(async () => payment),
    ratesFor: vi.fn(async () => rates),
    isRecorded: vi.fn(async (zeffyPaymentId) => recorded.includes(zeffyPaymentId)),
    handRecordedOnReview: vi.fn(async () => handRecorded),
    inZeffy: vi.fn(async (_paymentId, zeffyPaymentId, details) => {
      calls.inZeffy.push({ zeffyPaymentId, details });
      return inZeffy;
    }),
    notInZeffy: vi.fn(async (_paymentId, reason) => {
      calls.notInZeffy.push(reason);
    }),
  };
  return { store, calls };
}

interface Sent {
  method: string;
  url: string;
  body: unknown;
}

/** An answer from the stand-in, as JSON. */
function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Zeffy's client on a stand-in for Zeffy that gives these answers, in order. */
function zeffyAnswering(...answers: (Response | Error)[]) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    sent.push({
      method: init.method ?? "GET",
      url: String(input),
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    const next = answers.shift();
    if (!next) throw new Error("The stand-in for Zeffy has no answer left");
    if (next instanceof Error) throw next;
    return next;
  });
  return {
    zeffy: createZeffyClient({ apiKey: "made-up-zeffy-key", fetch, maxRetries: 0 }),
    sent,
  };
}

const campaignAnswer = () => answer(200, sponsorCampaign);
const createdAnswer = () => answer(201, offlineMembershipPayment);

describe("writeOfflinePaymentToZeffy", () => {
  it("writes a check to the level's membership form at its rate, and stores Zeffy's id", async () => {
    const { store, calls } = memoryStore();
    const { zeffy, sent } = zeffyAnswering(campaignAnswer(), createdAnswer());

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "written",
      zeffyPaymentId: offlineMembershipPayment.id,
    });

    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET ${API}/campaigns/${sponsorCampaign.id}`,
      `POST ${API}/payments`,
    ]);
    const body = sent[1].body;
    expect(createPaymentRequestSchema.strict().safeParse(body).success).toBe(true);
    const { rateId } = rateOf("sponsor");
    const [nameQuestion, emailQuestion] = sponsorCampaign.questions;
    expect(body).toStrictEqual({
      campaign_id: sponsorCampaign.id,
      tickets: [
        {
          rate_id: rateId,
          quantity: 1,
          attendees: [
            {
              answers: [
                { question_id: nameQuestion.id, answer: "Curtis Bell" },
                { question_id: emailQuestion.id, answer: "curtis.bell@example.com" },
              ],
            },
          ],
        },
      ],
      payment_method: "cheque",
      email: "curtis.bell@example.com",
      first_name: "Curtis",
      last_name: "Bell",
      payment_date: "2026-11-27T18:00:00.000Z",
      // Zeffy emails the member its confirmation: the website sends none (decision 0007).
      send_confirmation_email: true,
      // Whether dues are tax-deductible is the Society's call (decision 0022).
      generate_tax_receipt: false,
    });
    expect(GENERATE_TAX_RECEIPT).toBe(false);

    // Nothing recorded by hand for the member is on the review list.
    expect(store.handRecordedOnReview).toHaveBeenCalledWith(CURTIS.id, "sponsor");
    // Marked before the write, so a write whose answer never comes is looked for next time.
    expect(calls.notInZeffy).toEqual(["unconfirmed"]);
    const parsed = parseMembershipPayment(offlineMembershipPayment);
    expect(parsed.ok).toBe(true);
    expect(calls.inZeffy).toEqual([
      { zeffyPaymentId: offlineMembershipPayment.id, details: parsed.ok ? parsed.payment : null },
    ]);
  });

  it("keeps no answers with the payment, should Zeffy's copy have some", async () => {
    const { store, calls } = memoryStore();
    const { items } = artistAnswering("No, leave me out");
    const { zeffy } = zeffyAnswering(
      campaignAnswer(),
      answer(201, { ...offlineMembershipPayment, items }),
    );

    await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy });

    expect(calls.inZeffy).toMatchObject([
      { zeffyPaymentId: offlineMembershipPayment.id, details: { id: offlineMembershipPayment.id } },
    ]);
    expect(JSON.stringify(calls.inZeffy)).not.toMatch(/question|leave me out/i);
  });

  it("writes cash as cash, and leaves out the names a member hasn't given", async () => {
    const payment = { ...PAYMENT, kind: "cash" as const };
    const member = { ...CURTIS, firstName: null, lastName: "  " };
    const { store } = memoryStore({ payment, member });
    const { zeffy, sent } = zeffyAnswering(campaignAnswer(), createdAnswer());

    await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy });

    const body = sent[1].body as Record<string, unknown>;
    expect(body.payment_method).toBe("cash");
    expect(body).not.toHaveProperty("first_name");
    expect(body).not.toHaveProperty("last_name");
    // The name question gets no answer: Zeffy refuses the payment if it requires one.
    expect(body.tickets).toEqual([
      expect.objectContaining({
        attendees: [
          {
            answers: [{ question_id: sponsorCampaign.questions[1].id, answer: CURTIS.email }],
          },
        ],
      }),
    ]);
  });

  it("doesn't answer for an Artist about the Artist Directory, so that question is optional", async () => {
    const payment = { ...PAYMENT, level: "artist" as const };
    const { store } = memoryStore({ payment, rates: [rateOf("artist")] });
    const { zeffy, sent } = zeffyAnswering(answer(200, membershipCampaign), createdAnswer());

    await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy });

    const [name, email, directory] = membershipCampaign.questions;
    expect(sent[1].body).toMatchObject({
      tickets: [
        {
          rate_id: rateOf("artist").rateId,
          attendees: [
            {
              answers: [
                { question_id: name.id, answer: "Curtis Bell" },
                { question_id: email.id, answer: CURTIS.email },
              ],
            },
          ],
        },
      ],
    });
    // The launch runbook's step 8.2 says so too: Zeffy refuses a payment without a required answer.
    expect(directory).toMatchObject({ rate_ids: [rateOf("artist").rateId], required: false });
  });

  it("keeps the payment waiting when Zeffy refuses it with 403 organization_not_verified", async () => {
    const { store, calls } = memoryStore();
    const { zeffy } = zeffyAnswering(
      campaignAnswer(),
      answer(403, zeffyErrors.organizationNotVerified),
    );

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "waiting",
      problem: "not_verified",
      detail: null,
    });
    // A refusal means Zeffy has no payment, so the mark that it might is replaced.
    expect(calls.notInZeffy).toEqual(["unconfirmed", "not_verified"]);
    expect(calls.inZeffy).toEqual([]);
  });

  it("keeps the 'unconfirmed' mark when Zeffy can't be reached during the write", async () => {
    const { store, calls } = memoryStore();
    const { zeffy } = zeffyAnswering(campaignAnswer(), new TypeError("fetch failed"));

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "waiting",
      problem: "unconfirmed",
      detail: null,
    });
    expect(calls.notInZeffy).toEqual(["unconfirmed"]);
  });

  it.each<[string, Response, { problem: string; detail: string | null }, string[]]>([
    [
      "a server error, after which nobody can say whether Zeffy has it",
      answer(500, zeffyErrors.internalError),
      { problem: "unconfirmed", detail: "HTTP 500" },
      ["unconfirmed"],
    ],
    [
      "too many requests",
      answer(429, zeffyErrors.rateLimitExceeded),
      { problem: "busy", detail: null },
      ["unconfirmed", "busy"],
    ],
    [
      "another refusal, with Zeffy's code",
      answer(422, zeffyErrors.missingRequiredAnswers),
      { problem: "refused", detail: "HTTP 422 missing_required_answers" },
      ["unconfirmed", "refused: HTTP 422 missing_required_answers"],
    ],
    [
      "an answer that isn't a payment",
      answer(201, { object: "payment" }),
      { problem: "unconfirmed", detail: null },
      ["unconfirmed"],
    ],
  ])("after %s, says why it's waiting", async (_what, refusal, expected, reasons) => {
    const { store, calls } = memoryStore();
    const { zeffy } = zeffyAnswering(campaignAnswer(), refusal);

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "waiting",
      ...expected,
    });
    expect(calls.notInZeffy).toEqual(reasons);
  });

  it("sends nothing when Zeffy can't be reached for the membership form", async () => {
    const { store, calls } = memoryStore();
    const { zeffy, sent } = zeffyAnswering(new TypeError("fetch failed"));

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "waiting",
      problem: "unreachable",
      detail: null,
    });
    expect(sent).toHaveLength(1);
    expect(calls.notInZeffy).toEqual(["unreachable"]);
  });

  it("says when Zeffy has no campaign with the mapped id", async () => {
    const { store, calls } = memoryStore();
    const { zeffy, sent } = zeffyAnswering(answer(404, zeffyErrors.resourceNotFound));

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toMatchObject({
      status: "waiting",
      problem: "no_campaign",
    });
    expect(sent).toHaveLength(1);
    expect(calls.notInZeffy).toEqual(["no_campaign"]);
  });

  it.each<[string, Parameters<typeof memoryStore>[0], string]>([
    ["no member", { member: null }, "no_member"],
    ["no rate for the level", { rates: [] }, "no_rate"],
    [
      "more than one rate for the level",
      { rates: [rateOf("sponsor"), { campaignId: sponsorCampaign.id, rateId: "x" }] },
      "several_rates",
    ],
  ])("with %s, asks Zeffy nothing", async (_what, setup, problem) => {
    const { store, calls } = memoryStore(setup);
    const { zeffy, sent } = zeffyAnswering();

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toMatchObject({
      status: "waiting",
      problem,
    });
    expect(sent).toEqual([]);
    expect(calls.notInZeffy).toEqual([problem]);
  });

  it("waits, sending nothing, while a payment recorded by hand for the member is on the review list", async () => {
    // It may be this one, recorded in Zeffy by hand: processed on the review list, it's linked to
    // this one. Written now, Zeffy would have it twice, and that one would be a second year.
    const { store, calls } = memoryStore({ handRecorded: true });
    const { zeffy, sent } = zeffyAnswering(campaignAnswer());

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "waiting",
      problem: "hand_recorded",
      detail: null,
    });
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET ${API}/campaigns/${sponsorCampaign.id}`,
    ]);
    expect(store.handRecordedOnReview).toHaveBeenCalledWith(CURTIS.id, "sponsor");
    expect(calls.notInZeffy).toEqual(["hand_recorded"]);
    expect(calls.inZeffy).toEqual([]);
  });

  it("while ZEFFY_API_KEY is unset, flags the payment 'not connected'", async () => {
    const { store, calls } = memoryStore();

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy: null })).toEqual({
      status: "waiting",
      problem: "not_connected",
      detail: null,
    });
    expect(calls.notInZeffy).toEqual(["not_connected"]);
  });

  it("never writes a payment counted as in Zeffy with two records again", async () => {
    const payment = { ...PAYMENT, inZeffy: true, zeffyError: "conflict" };
    const { store, calls } = memoryStore({ payment });
    const { zeffy, sent } = zeffyAnswering();

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "conflict",
      zeffyPaymentId: null,
    });
    expect(sent).toEqual([]);
    expect(calls.notInZeffy).toEqual([]);
  });

  it("does nothing for a payment Zeffy has already", async () => {
    const payment = { ...PAYMENT, inZeffy: true, zeffyPaymentId: offlineMembershipPayment.id };
    const { store, calls } = memoryStore({ payment });
    const { zeffy, sent } = zeffyAnswering();

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "written",
      zeffyPaymentId: offlineMembershipPayment.id,
    });
    expect(sent).toEqual([]);
    expect(calls.notInZeffy).toEqual([]);
  });

  it("says when the database has two records of the payment Zeffy returned", async () => {
    const { store } = memoryStore({ inZeffy: "conflict" });
    const { zeffy } = zeffyAnswering(campaignAnswer(), createdAnswer());

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "conflict",
      zeffyPaymentId: offlineMembershipPayment.id,
    });
  });

  it("throws for a payment that isn't there", async () => {
    const { store } = memoryStore({ payment: null });
    await expect(writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy: null })).rejects.toThrow(
      `There's no check or cash payment ${PAYMENT.id}`,
    );
  });

  it("takes the payment's write for two minutes before it reads the payment", async () => {
    const { store, calls } = memoryStore();
    const { zeffy } = zeffyAnswering(campaignAnswer(), createdAnswer());
    const now = Date.parse("2026-11-30T13:00:05Z");

    await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy, clock: () => now });
    expect(calls.claims).toEqual([
      { paymentId: PAYMENT.id, at: new Date(now), leaseSeconds: WRITE_LEASE_SECONDS },
    ]);
    expect(WRITE_LEASE_SECONDS).toBe(120);
    // Read after the claim, so the payment carries the last try's 'unconfirmed' mark.
    expect(vi.mocked(store.claimWrite).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(store.payment).mock.invocationCallOrder[0],
    );
  });

  it("leaves a payment another try is writing alone: nothing sent, nothing marked", async () => {
    // The website's write right after recording and the daily job's: without the claim both would
    // send it, and Zeffy's second payment would be applied as a new one.
    const { store, calls } = memoryStore({ claimed: false });
    const { zeffy, sent } = zeffyAnswering();

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
      status: "waiting",
      problem: "writing",
      detail: null,
    });
    expect(sent).toEqual([]);
    expect(calls.notInZeffy).toEqual([]);
    expect(calls.inZeffy).toEqual([]);
  });

  it("says a payment is in Zeffy when another try holds its write and has finished", async () => {
    const payment = { ...PAYMENT, inZeffy: true, zeffyPaymentId: offlineMembershipPayment.id };
    const { store } = memoryStore({ payment, claimed: false });

    expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy: null })).toEqual({
      status: "written",
      zeffyPaymentId: offlineMembershipPayment.id,
    });
  });

  describe("after a write Zeffy didn't confirm", () => {
    const unconfirmed = { ...PAYMENT, zeffyError: "unconfirmed" };

    it("finds the payment it made in Zeffy and links it, without writing again", async () => {
      const { store, calls } = memoryStore({ payment: unconfirmed });
      const { zeffy, sent } = zeffyAnswering(answer(200, zeffyList([offlineMembershipPayment])));

      expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
        status: "written",
        zeffyPaymentId: offlineMembershipPayment.id,
      });

      expect(sent).toHaveLength(1);
      const url = new URL(sent[0].url);
      expect(`${sent[0].method} ${url.origin}${url.pathname}`).toBe(`GET ${API}/payments`);
      expect(url.searchParams.get("campaign")).toBe(sponsorCampaign.id);
      // From a day before it was paid (it was recorded later), in Zeffy's Unix seconds.
      expect(url.searchParams.get("created[gte]")).toBe(
        String(Date.parse("2026-11-26T18:00:00Z") / 1000),
      );
      expect(calls.inZeffy.map((call) => call.zeffyPaymentId)).toEqual([
        offlineMembershipPayment.id,
      ]);
      expect(calls.notInZeffy).toEqual([]);
    });

    it.each<[string, object]>([
      ["paid online", { type: "online" }],
      ["imported", { type: "imported" }],
      [
        "for another address",
        { buyer: { ...offlineMembershipPayment.buyer, email: "someone.else@example.com" } },
      ],
      [
        "at another rate",
        {
          items: offlineMembershipPayment.items.map((item) => ({
            ...item,
            rate_id: rateOf("artist").rateId,
          })),
        },
      ],
    ])("doesn't take a payment %s for it, and writes it again", async (_what, change) => {
      const { store, calls } = memoryStore({ payment: unconfirmed });
      const { zeffy, sent } = zeffyAnswering(
        answer(200, zeffyList([{ ...offlineMembershipPayment, ...change }])),
        campaignAnswer(),
        createdAnswer(),
      );

      expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toMatchObject({
        status: "written",
      });
      expect(sent.map((request) => request.method)).toEqual(["GET", "GET", "POST"]);
      expect(calls.notInZeffy).toEqual(["unconfirmed"]);
    });

    it("doesn't take a payment the website has recorded already", async () => {
      const { store } = memoryStore({
        payment: unconfirmed,
        recorded: [offlineMembershipPayment.id],
      });
      const { zeffy, sent } = zeffyAnswering(
        answer(200, zeffyList([offlineMembershipPayment])),
        campaignAnswer(),
        createdAnswer(),
      );

      await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy });
      expect(sent.map((request) => request.method)).toEqual(["GET", "GET", "POST"]);
    });

    it("links the payment it made, found in Zeffy, before it looks at the review list", async () => {
      const { store, calls } = memoryStore({ payment: unconfirmed, handRecorded: true });
      const { zeffy, sent } = zeffyAnswering(answer(200, zeffyList([offlineMembershipPayment])));

      expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
        status: "written",
        zeffyPaymentId: offlineMembershipPayment.id,
      });
      expect(sent).toHaveLength(1);
      expect(store.handRecordedOnReview).not.toHaveBeenCalled();
      expect(calls.notInZeffy).toEqual([]);
    });

    it("stays unconfirmed, sending nothing, when the look-up fails", async () => {
      const { store, calls } = memoryStore({ payment: unconfirmed });
      const { zeffy, sent } = zeffyAnswering(new TypeError("fetch failed"));

      expect(await writeOfflinePaymentToZeffy(PAYMENT.id, { store, zeffy })).toEqual({
        status: "waiting",
        problem: "unconfirmed",
        detail: null,
      });
      expect(sent).toHaveLength(1);
      expect(calls.notInZeffy).toEqual([]);
    });
  });
});

describe("recordOfflinePayment", () => {
  // Monday, November 30, 2026, 9:00 Central.
  const NOW = Date.parse("2026-11-30T15:00:00Z");
  const INPUT = {
    requestId: "00000000-0000-4000-8200-0000000000b1",
    profileId: CURTIS.id,
    kind: "check" as const,
    level: "sponsor" as const,
    paidOn: "2026-11-27",
    recordedBy: "00000000-0000-4000-8100-000000000001",
  };
  const RECORDED: RecordResult = {
    outcome: "recorded",
    paymentId: PAYMENT.id,
    expiresAt: "2028-01-15T18:00:00+00:00",
  };

  it("records the payment at the level's dues, a year on from the current expiry, then writes it to Zeffy", async () => {
    const { store, calls } = memoryStore({ record: [RECORDED] });

    const outcome = await recordOfflinePayment(INPUT, { store, zeffy: null, clock: () => NOW });

    expect(calls.record).toEqual([
      {
        requestId: INPUT.requestId,
        profileId: CURTIS.id,
        kind: "check",
        level: "sponsor",
        amountCents: 50000,
        // Noon Central on the day it was paid.
        paidAt: new Date("2026-11-27T18:00:00Z"),
        expiresAtWas: CURTIS.expiresAt,
        periodEnd: new Date("2028-01-15T18:00:00Z"),
        recordedBy: INPUT.recordedBy,
      },
    ]);
    expect(outcome).toEqual({
      outcome: "recorded",
      paymentId: PAYMENT.id,
      expiresAt: RECORDED.expiresAt,
      zeffy: { status: "waiting", problem: "not_connected", detail: null },
    });
  });

  it("records the payment but doesn't write it to Zeffy while one recorded there by hand is on the review list", async () => {
    // Someone recorded it in Zeffy by hand first, under the member's former address, say: applied
    // to the member from the review list, that one is linked to this one instead.
    const { store, calls } = memoryStore({ record: [RECORDED], handRecorded: true });
    const { zeffy, sent } = zeffyAnswering(campaignAnswer());

    expect(await recordOfflinePayment(INPUT, { store, zeffy, clock: () => NOW })).toEqual({
      outcome: "recorded",
      paymentId: PAYMENT.id,
      expiresAt: RECORDED.expiresAt,
      zeffy: { status: "waiting", problem: "hand_recorded", detail: null },
    });
    expect(sent.map(({ method }) => method)).toEqual(["GET"]);
    expect(calls.notInZeffy).toEqual(["hand_recorded"]);
  });

  it("gives a lapsed member a year from the day they paid", async () => {
    const member = { ...CURTIS, expiresAt: "2026-06-01T17:00:00+00:00" };
    const { store, calls } = memoryStore({ member, record: [RECORDED] });

    await recordOfflinePayment(INPUT, { store, zeffy: null, clock: () => NOW });

    expect(calls.record[0].periodEnd).toEqual(new Date("2027-11-27T18:00:00Z"));
  });

  it("works the period out again when the expiry changed meanwhile", async () => {
    const { store, calls } = memoryStore({
      record: [
        { outcome: "stale", paymentId: null, expiresAt: "2027-02-01T18:00:00+00:00" },
        RECORDED,
      ],
    });

    expect(
      await recordOfflinePayment(INPUT, { store, zeffy: null, clock: () => NOW }),
    ).toMatchObject({ outcome: "recorded" });
    expect(calls.member).toBe(2);
    expect(calls.record).toHaveLength(2);
  });

  it("gives up when the expiry keeps changing", async () => {
    const stale: RecordResult = { outcome: "stale", paymentId: null, expiresAt: null };
    const { store } = memoryStore({ record: [stale, stale, stale, stale, RECORDED] });

    await expect(
      recordOfflinePayment(INPUT, { store, zeffy: null, clock: () => NOW }),
    ).rejects.toThrow(`while a payment for profile ${CURTIS.id} was recorded`);
  });

  it("records a form sent twice once, and doesn't write it to Zeffy again", async () => {
    const { store, calls } = memoryStore({
      record: [
        { outcome: "already_recorded", paymentId: PAYMENT.id, expiresAt: RECORDED.expiresAt },
      ],
    });

    expect(await recordOfflinePayment(INPUT, { store, zeffy: null, clock: () => NOW })).toEqual({
      outcome: "already_recorded",
      paymentId: PAYMENT.id,
      expiresAt: RECORDED.expiresAt,
    });
    expect(calls.notInZeffy).toEqual([]);
  });

  it("keeps the payment recorded when the database fails during the Zeffy step", async () => {
    const { store } = memoryStore({ record: [RECORDED] });
    store.notInZeffy = vi.fn(async () => {
      throw new Error("Recording why payment x isn't in Zeffy: XX000 the database is down");
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      expect(await recordOfflinePayment(INPUT, { store, zeffy: null, clock: () => NOW })).toEqual({
        outcome: "recorded",
        paymentId: PAYMENT.id,
        expiresAt: RECORDED.expiresAt,
        // Nobody can say whether a write went out: the daily job looks in Zeffy first.
        zeffy: { status: "waiting", problem: "unconfirmed", detail: null },
      });
      expect(consoleError).toHaveBeenCalledOnce();
      expect(consoleError.mock.calls[0].join(" ")).toContain(`payment ${PAYMENT.id}`);
      expect(consoleError.mock.calls[0].join(" ")).not.toContain(CURTIS.email);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("records nothing for a member who isn't there", async () => {
    const { store, calls } = memoryStore({ member: null });

    expect(await recordOfflinePayment(INPUT, { store, zeffy: null, clock: () => NOW })).toEqual({
      outcome: "no_member",
    });
    expect(calls.record).toEqual([]);
  });
});

describe("offlinePaidAt", () => {
  it.each([
    ["a day in winter", "2026-11-27", "2026-11-27T18:00:00.000Z"],
    ["a day in summer (Central Daylight Time)", "2026-07-01", "2026-07-01T17:00:00.000Z"],
    ["today, recorded after noon", "2026-11-30", "2026-11-30T18:00:00.000Z"],
  ])("dates %s at noon Central", (_what, paidOn, expected) => {
    expect(offlinePaidAt(paidOn, new Date("2026-11-30T20:00:00Z")).toISOString()).toBe(expected);
  });

  it("dates today's payment now when it's recorded before noon", () => {
    const now = new Date("2026-11-30T15:00:00Z");
    expect(offlinePaidAt("2026-11-30", now)).toEqual(now);
  });
});

describe("duesCents", () => {
  it("is the level's yearly dues, in cents", () => {
    expect(duesCents("individual")).toBe(3000);
    expect(duesCents("artist")).toBe(5000);
    expect(duesCents("sponsor")).toBe(50000);
  });
});
