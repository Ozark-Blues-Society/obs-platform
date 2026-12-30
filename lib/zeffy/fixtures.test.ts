// @vitest-environment node
// The level-mapping config holds the Society's Zeffy membership forms as built (decision 0026), and
// the Zeffy fixtures hold what M-5, A-1 and the Z-items test against: nothing real but those forms'
// ids. (lib/zeffy/schemas.test.ts checks the fixtures' shape against the spec snapshot.)
import { describe, expect, it } from "vitest";
import * as fixtures from "./fixtures";
import {
  MEMBERSHIP_CAMPAIGN_ID,
  SPONSOR_CAMPAIGN,
  sponsorTierMapping,
  SYNTHETIC_ZEFFY_ID,
  syntheticZeffyId,
  ZEFFY_LEVEL_MAPPING,
} from "./level-mapping";

const {
  artistMembershipPayment,
  donationCampaign,
  disputedMembershipPayment,
  fixtureLevelMapping,
  membershipCampaign,
  offlineMembershipPayment,
  recurringMembershipPayment,
  refundedMembershipPayment,
  sponsorCampaign,
  ticketingCampaign,
  zeffyErrors,
} = fixtures;

/** A Zeffy id: a UUID, as Zeffy's campaign and rate ids are. */
const ZEFFY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The ids of the Society's membership form, as Parker read them from Zeffy (decision 0026). Artist
 * is the rate that was Band, and Business is no longer offered (decision 0041).
 */
const AS_BUILT = {
  campaign: "902707e5-1b71-4bad-b582-6a6e1f7d9604",
  individual: "a0ec29d4-ba56-470f-972c-1ab3b514c19a",
  artist: "174f24de-2cf7-4760-8292-e40f83555c45",
  business: "556b6feb-3c73-42c8-8eba-a30e2180c045",
};

describe("ZEFFY_LEVEL_MAPPING", () => {
  it("maps the membership form's Individual and Artist rates, and not its Business rate", () => {
    expect(MEMBERSHIP_CAMPAIGN_ID).toBe(AS_BUILT.campaign);
    expect(ZEFFY_LEVEL_MAPPING.filter((m) => m.level !== "sponsor")).toEqual([
      { campaignId: AS_BUILT.campaign, rateId: AS_BUILT.individual, level: "individual" },
      { campaignId: AS_BUILT.campaign, rateId: AS_BUILT.artist, level: "artist" },
    ]);
    // A payment at it waits on the review list, for an administrator to decide.
    expect(ZEFFY_LEVEL_MAPPING.map((m) => m.rateId)).not.toContain(AS_BUILT.business);
  });

  it("maps every rate of the sponsors' campaign to Sponsor, and no other rate", () => {
    // The sponsors' campaign ids are pending (decision 0026): until they come, no rate buys Sponsor,
    // so a sponsor's payment goes to the review list.
    expect(ZEFFY_LEVEL_MAPPING.filter((m) => m.level === "sponsor")).toEqual(
      sponsorTierMapping(SPONSOR_CAMPAIGN),
    );
    expect(ZEFFY_LEVEL_MAPPING.filter((m) => m.campaignId !== MEMBERSHIP_CAMPAIGN_ID)).toEqual(
      sponsorTierMapping(SPONSOR_CAMPAIGN),
    );
    expect(SPONSOR_CAMPAIGN?.campaignId).not.toBe(MEMBERSHIP_CAMPAIGN_ID);
  });

  it("gives each tier of a sponsors' campaign the Sponsor level, whatever the tier", () => {
    const campaign = {
      campaignId: syntheticZeffyId("campaign", 90),
      rateIds: [syntheticZeffyId("rate", 90), syntheticZeffyId("rate", 91)],
    };
    expect(sponsorTierMapping(campaign)).toEqual([
      { campaignId: campaign.campaignId, rateId: campaign.rateIds[0], level: "sponsor" },
      { campaignId: campaign.campaignId, rateId: campaign.rateIds[1], level: "sponsor" },
    ]);
    expect(sponsorTierMapping({ ...campaign, rateIds: [] })).toEqual([]);
    expect(sponsorTierMapping(null)).toEqual([]);
  });

  it("holds Zeffy's real ids, each rate once, and none of the fixtures' synthetic ones", () => {
    const keys = ZEFFY_LEVEL_MAPPING.map(({ campaignId, rateId }) => `${campaignId} ${rateId}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const { campaignId, rateId } of ZEFFY_LEVEL_MAPPING) {
      for (const zeffyId of [campaignId, rateId]) {
        expect(zeffyId).toMatch(ZEFFY_ID);
        expect(zeffyId).not.toMatch(SYNTHETIC_ZEFFY_ID);
      }
    }
    expect(syntheticZeffyId("rate", 4)).toBe("00000000-0000-4000-8300-020000000004");
  });
});

describe("the Zeffy fixtures", () => {
  const everything = JSON.stringify(fixtures);

  it("use synthetic ids and @example.com addresses only, but the membership form's real ids", () => {
    const uuids = everything.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    );
    expect(uuids?.length).toBeGreaterThan(50);
    const asBuilt = new Set(Object.values(AS_BUILT));
    for (const uuid of uuids ?? []) {
      if (!asBuilt.has(uuid)) expect(uuid).toMatch(SYNTHETIC_ZEFFY_ID);
    }
    const addresses = everything.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    expect(addresses.length).toBeGreaterThan(5);
    for (const address of addresses) expect(address).toMatch(/@example\.com$/);
    const links = everything.match(/https?:\/\/[^"\s]+/g) ?? [];
    for (const link of links) expect(link).toMatch(/^https:\/\/(example\.com|api\.zeffy\.com)\//);
  });

  it("sell the mapped rates: the membership form's, by Zeffy's names, and a sponsors' stand-in", () => {
    expect(membershipCampaign.id).toBe(MEMBERSHIP_CAMPAIGN_ID);
    expect(membershipCampaign.rates.map(({ id, title, amount }) => [id, title, amount])).toEqual([
      [AS_BUILT.individual, "Individual", 3000],
      [AS_BUILT.artist, "Artist", 5000],
    ]);
    // The sponsors' own campaign (decision 0026), until its ids arrive: one tier, Sponsor (§8).
    expect(sponsorCampaign.id).toMatch(SYNTHETIC_ZEFFY_ID);
    expect(sponsorCampaign.rates.map(({ title, amount }) => [title, amount])).toEqual([
      ["Sponsor", 50000],
    ]);
    expect(fixtureLevelMapping).toEqual([
      ...ZEFFY_LEVEL_MAPPING,
      ...sponsorTierMapping({
        campaignId: sponsorCampaign.id,
        rateIds: [sponsorCampaign.rates[0].id],
      }),
    ]);
    for (const campaign of [membershipCampaign, sponsorCampaign]) {
      const rateIds = campaign.rates.map((rate) => rate.id);
      const [name, email, ...others] = campaign.questions;
      for (const question of [name, email]) expect(question.rate_ids).toEqual(rateIds);
      // The question about the Artist Directory, on the Artist rate only.
      expect(others.map((question) => question.rate_ids)).toEqual(
        campaign === membershipCampaign ? [[AS_BUILT.artist]] : [],
      );
    }
    const memberships = [
      artistMembershipPayment,
      recurringMembershipPayment,
      refundedMembershipPayment,
      disputedMembershipPayment,
      offlineMembershipPayment,
    ];
    for (const payment of memberships) {
      expect(payment.campaign_category).toBe("membership");
      const [item] = payment.items;
      expect(
        fixtureLevelMapping.some(
          (mapping) =>
            mapping.campaignId === payment.campaign_id && mapping.rateId === item.rate_id,
        ),
      ).toBe(true);
    }
    expect(offlineMembershipPayment.campaign_id).toBe(sponsorCampaign.id);
  });

  it("cover auto-renew, a full refund, a lost dispute and a payment recorded by hand", () => {
    expect(recurringMembershipPayment.recurring).toMatchObject({
      is_recurring: true,
      status: "active",
      current_period_end: 1826731800,
    });
    expect(refundedMembershipPayment.refund_status).toBe("full");
    expect(refundedMembershipPayment.refunds.map((refund) => refund.amount)).toEqual([
      refundedMembershipPayment.amount,
    ]);
    expect(disputedMembershipPayment.dispute?.status).toBe("lost");
    expect(offlineMembershipPayment).toMatchObject({ type: "manual", recurring: null });
  });

  it("have a ticketing campaign with dates and rates, and a donation form", () => {
    expect(ticketingCampaign.type).toBe("ticketing");
    expect(ticketingCampaign.occurrences).toHaveLength(2);
    expect(ticketingCampaign.rates.length).toBeGreaterThan(1);
    expect(donationCampaign.type).toBe("donation_form");
  });

  it("have an error envelope whose status matches each failure", () => {
    const statuses = Object.values(zeffyErrors).map((envelope) => envelope.error.status);
    expect(statuses).toEqual([400, 401, 403, 404, 409, 422, 429, 500]);
    expect(zeffyErrors.organizationNotVerified.error.code).toBe("organization_not_verified");
  });
});
