import { describe, expect, it } from "vitest";
import { BOARD_BENEFITS } from "@/sanity/schemas/board-benefits";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { benefitsByLevel, type BenefitRow } from "./benefits";

const row = (key: string, levels: MembershipLevel[]): BenefitRow => ({
  key,
  text: `Benefit ${key}`,
  levels,
});
const keys = (benefits: { key: string }[]) => benefits.map((benefit) => benefit.key);

describe("benefitsByLevel", () => {
  it("lists the board's table as four cards that build on each other", () => {
    const cards = benefitsByLevel(
      BOARD_BENEFITS.map(({ _key, benefit, levels }) => ({ key: _key, text: benefit, levels })),
    );
    expect(cards.individual.includes).toBeUndefined();
    expect(keys(cards.individual.benefits)).toEqual([
      "classifieds",
      "calendar",
      "newsletter",
      "drawings",
      "merch",
      "directory",
    ]);
    expect(cards.band).toEqual({
      includes: "individual",
      benefits: [
        { key: "booking-contacts", text: "Venue directory: booking contacts" },
        { key: "gigs", text: "Post gigs on the Event Calendar" },
      ],
    });
    expect(cards.business.includes).toBe("band");
    expect(keys(cards.business.benefits)).toEqual(["presales"]);
    expect(cards.sponsor.includes).toBe("business");
    // In the table's order.
    expect(keys(cards.sponsor.benefits)).toEqual(["sponsor-discount", "spotlight"]);
  });

  it("lists all of a level's benefits when it lacks one of the level before", () => {
    const cards = benefitsByLevel([
      row("a", ["individual", "band", "sponsor"]),
      row("b", ["band", "business", "sponsor"]),
    ]);
    // Business doesn't get a, so it doesn't build on Band; Sponsor builds on Business.
    expect(cards.band).toEqual({ includes: "individual", benefits: [benefit("b")] });
    expect(cards.business).toEqual({ benefits: [benefit("b")] });
    expect(cards.sponsor).toEqual({ includes: "business", benefits: [benefit("a")] });
  });

  it("doesn't build on a level that has no benefits", () => {
    const cards = benefitsByLevel([row("a", ["band", "business", "sponsor"])]);
    expect(cards.individual).toEqual({ benefits: [] });
    expect(cards.band).toEqual({ benefits: [benefit("a")] });
    expect(cards.business).toEqual({ includes: "band", benefits: [] });
  });

  it("gives every level an empty card for an empty table", () => {
    expect(benefitsByLevel([])).toEqual({
      individual: { benefits: [] },
      band: { benefits: [] },
      business: { benefits: [] },
      sponsor: { benefits: [] },
    });
  });
});

function benefit(key: string) {
  return { key, text: `Benefit ${key}` };
}
