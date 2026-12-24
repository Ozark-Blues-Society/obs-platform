import { describe, expect, it } from "vitest";
import { MEMBERSHIP_LEVELS } from "@/sanity/schemas/options";
import { formatDues, LEVEL_DUES, LOWEST_DUES } from "./levels";

describe("LEVEL_DUES", () => {
  it("has the board's four levels and yearly prices, cheapest first", () => {
    // docs/spec/board-decisions.md §1.
    expect(LEVEL_DUES.map(({ title, pricePerYear }) => [title, pricePerYear])).toEqual([
      ["Individual", 30],
      ["Band", 50],
      ["Business", 100],
      ["Sponsor", 500],
    ]);
    expect(LEVEL_DUES.map((dues) => dues.level)).toEqual(
      MEMBERSHIP_LEVELS.map((level) => level.value),
    );
    expect(LEVEL_DUES.every((dues) => dues.forWhom.length > 0)).toBe(true);
  });
});

describe("formatDues", () => {
  it("writes whole dollars", () => {
    expect(formatDues(30)).toBe("$30");
    expect(formatDues(1500)).toBe("$1,500");
  });
});

describe("LOWEST_DUES", () => {
  it("is the Individual level's price", () => {
    expect(LOWEST_DUES).toBe("$30");
  });
});
