/**
 * The Zeffy ticket sales of the events in ./sanity-events.mts, as the e2e stand-in for Zeffy's API
 * (e2e/support/zeffy-stand-in.mts) serves them, for the event pages' Buy tickets and ticket prices
 * (backlog Z-3). Synthetic, like lib/zeffy/fixtures.ts, which the open concert's comes from.
 */
import { ticketingCampaign } from "../../lib/zeffy/fixtures.ts";
import { syntheticZeffyId as id } from "../../lib/zeffy/level-mapping.ts";
import { MEMBERS_ONLY_MARKER } from "./sanity-content.mts";

const [generalAdmission] = ticketingCampaign.rates;

export const ZEFFY_CAMPAIGNS = {
  /**
   * The open concert's: general admission $20, and VIP $45 with a note ("Front tables") and 40
   * seats, its capacity, which the page never shows.
   */
  concert: ticketingCampaign,
  /** The members-only social's: its rate's name holds the members-only marker. */
  social: {
    ...ticketingCampaign,
    id: id("campaign", 21),
    title: "E2E members social",
    rates: [
      {
        ...generalAdmission,
        id: id("rate", 21),
        title: `Members' ticket ${MEMBERS_ONLY_MARKER}`,
        amount: 500,
      },
    ],
  },
};

/** A ticket sale Zeffy fails on: the stand-in answers 500. The weekly jam links to it. */
export const FAILING_CAMPAIGN_ID = id("campaign", 29);
