// Which membership level each rate of the Society's Zeffy membership forms buys (decision 0007,
// backlog M-3). Zeffy payments carry no metadata, so a payment's level comes from the rate on its
// item: M-5 looks up campaign_id + rate_id in the zeffy_level_mappings table, which administrators
// edit, and sends a payment whose rate isn't there to its admin review list.
//
// This config holds the Society's forms as built in its Zeffy account (decision 0026), with their
// real ids: they're the forms' public ids, not secrets, and no Zeffy key is involved (decision
// 0007). It seeds the table locally (supabase/seed.sql, by `pnpm fixtures:generate`), and the Zeffy
// fixtures (lib/zeffy/fixtures.ts) sell these rates. Staging and production get the same rows at
// launch (backlog Q-5).
//
// Plain Node imports this file (scripts/fixtures/seed-sql.mts), so it imports nothing but types,
// by relative path.
import type { MembershipLevel } from "../../sanity/schemas/options.ts";

/** What a synthetic Zeffy id stands for: the two digits after 8300- in syntheticZeffyId(). */
const ZEFFY_ID_KINDS = {
  campaign: "01",
  rate: "02",
  payment: "03",
  contact: "04",
  occurrence: "05",
  item: "06",
  refund: "07",
  dispute: "08",
  question: "09",
  choice: "10",
  subscription: "11",
  user: "12",
  fund: "13",
  event: "14",
} as const;

/**
 * A synthetic Zeffy id, a UUID like Zeffy's own: 00000000-0000-4000-8300-KKNNNNNNNNNN, where KK
 * says what it is and N counts. The fixture members' ids use 8100- and the listings' 8200-, so
 * synthetic ids are easy to spot and never clash with real ones.
 */
export function syntheticZeffyId(kind: keyof typeof ZEFFY_ID_KINDS, n: number): string {
  return `00000000-0000-4000-8300-${ZEFFY_ID_KINDS[kind]}${String(n).padStart(10, "0")}`;
}

/** Every synthetic Zeffy id matches this. */
export const SYNTHETIC_ZEFFY_ID = /^00000000-0000-4000-8300-\d{12}$/;

export interface ZeffyLevelMapping {
  /** The Zeffy campaign: a membership form. */
  campaignId: string;
  /** One of the form's rates. */
  rateId: string;
  level: MembershipLevel;
}

/**
 * The Society's membership form on Zeffy, "Ozark Blues Society NWA's Membership" (decision 0026): a
 * ticketing campaign with one yearly rate for each level but Sponsor, named like the levels. Artist
 * is the rate that was Band, renamed (decision 0041).
 */
export const MEMBERSHIP_CAMPAIGN_ID = "902707e5-1b71-4bad-b582-6a6e1f7d9604";

/** A membership campaign whose rates all buy one level: the sponsors' campaign (decision 0026). */
export interface ZeffyTierCampaign {
  campaignId: string;
  /** One rate per tier. */
  rateIds: readonly string[];
}

/**
 * The sponsors' own Zeffy campaign, one rate per sponsor tier (decision 0026). Its ids are pending:
 * Parker sends them once it's built. Until then a payment on it goes to the review list, as any
 * rate missing from the mapping does. With more than one tier, A-1 can't pick a sponsor's rate by
 * level alone (several_rates in ./offline-payments.ts): follow-up op-podqi.
 */
export const SPONSOR_CAMPAIGN: ZeffyTierCampaign | null = null;

/** Every rate of the sponsors' campaign buys a Sponsor membership, whatever its tier. */
export function sponsorTierMapping(campaign: ZeffyTierCampaign | null): ZeffyLevelMapping[] {
  if (!campaign) return [];
  const { campaignId, rateIds } = campaign;
  return rateIds.map((rateId) => ({ campaignId, rateId, level: "sponsor" }));
}

export const ZEFFY_LEVEL_MAPPING: readonly ZeffyLevelMapping[] = [
  // The membership form's rates: Individual and Artist. Its Business rate (decision 0026) isn't
  // here, because the Society no longer offers that level (decision 0041): if someone still pays
  // for it, the payment goes to the review list, where an administrator decides.
  {
    campaignId: MEMBERSHIP_CAMPAIGN_ID,
    rateId: "a0ec29d4-ba56-470f-972c-1ab3b514c19a",
    level: "individual",
  },
  {
    campaignId: MEMBERSHIP_CAMPAIGN_ID,
    rateId: "174f24de-2cf7-4760-8292-e40f83555c45",
    level: "artist",
  },
  ...sponsorTierMapping(SPONSOR_CAMPAIGN),
];
