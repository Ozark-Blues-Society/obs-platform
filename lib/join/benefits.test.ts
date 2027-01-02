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
  it("lists the board's table as cards that build on Individual", () => {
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
      "gigs",
    ]);
    expect(cards.artist).toEqual({
      includes: "individual",
      benefits: [{ key: "artist-directory", text: "Listing in the public Artist Directory" }],
    });
    // Sponsor doesn't get the listing, so its card builds on Individual too. In the table's order.
    expect(cards.sponsor.includes).toBe("individual");
    expect(keys(cards.sponsor.benefits)).toEqual(["sponsor-discount", "presales", "spotlight"]);
  });

  it("builds on the nearest level whose benefits it has all of", () => {
    const cards = benefitsByLevel([
      row("a", ["individual", "artist", "sponsor"]),
      row("b", ["artist", "sponsor"]),
      row("c", ["sponsor"]),
    ]);
    expect(cards.artist).toEqual({ includes: "individual", benefits: [benefit("b")] });
    expect(cards.sponsor).toEqual({ includes: "artist", benefits: [benefit("c")] });
  });

  it("lists all of a level's benefits when every level before it has one it lacks", () => {
    const cards = benefitsByLevel([
      row("a", ["individual", "artist"]),
      row("b", ["artist", "sponsor"]),
      row("c", ["sponsor"]),
    ]);
    expect(cards.sponsor).toEqual({ benefits: [benefit("b"), benefit("c")] });
  });

  it("doesn't build on a level that has no benefits", () => {
    const cards = benefitsByLevel([row("a", ["artist", "sponsor"])]);
    expect(cards.individual).toEqual({ benefits: [] });
    expect(cards.artist).toEqual({ benefits: [benefit("a")] });
    expect(cards.sponsor).toEqual({ includes: "artist", benefits: [] });
  });

  it("gives every level an empty card for an empty table", () => {
    expect(benefitsByLevel([])).toEqual({
      individual: { benefits: [] },
      artist: { benefits: [] },
      sponsor: { benefits: [] },
    });
  });
});

function benefit(key: string) {
  return { key, text: `Benefit ${key}` };
}
