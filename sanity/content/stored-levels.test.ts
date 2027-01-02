// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { describe, expect, it } from "vitest";
import { MEMBERSHIP_LEVELS, RETIRED_LEVELS } from "@/sanity/schemas/options";
import { currentLevels, namesLevel } from "./stored-levels";

const LEVELS = MEMBERSHIP_LEVELS.map(({ value }) => value);

describe("RETIRED_LEVELS", () => {
  it("counts Band as Artist and Business as Sponsor, never as a level everyone can have", () => {
    expect(RETIRED_LEVELS.map(({ value, now }) => [value, now])).toEqual([
      ["band", "artist"],
      ["business", "sponsor"],
    ]);
    // An old name that were also a current level would mean two things.
    for (const { value } of RETIRED_LEVELS) expect(LEVELS).not.toContain(value);
  });
});

describe("currentLevels", () => {
  it.each([
    [
      ["band", "business", "sponsor"],
      ["artist", "sponsor"],
    ],
    [["band"], ["artist"]],
    [["business"], ["sponsor"]],
    [
      ["individual", "band", "business", "sponsor"],
      ["individual", "artist", "sponsor"],
    ],
    [
      ["individual", "artist"],
      ["individual", "artist"],
    ],
    [[], []],
  ])("reads %j as %j", (stored, today) => {
    expect(currentLevels(stored)).toEqual(today);
  });

  it("keeps a name it doesn't know, which matches no member", () => {
    expect(currentLevels(["family", "constructor", ""])).toEqual(["family", "constructor", ""]);
  });
});

describe("namesLevel", () => {
  it("agrees with currentLevels on every mix of old and new names, for every level", async () => {
    const names = [...LEVELS, ...RETIRED_LEVELS.map(({ value }) => value), "family"];
    const tree = parse(`${namesLevel("$level", "$levels")} == true`);
    for (let mix = 0; mix < 2 ** names.length; mix++) {
      const levels = names.filter((_, i) => mix & (2 ** i));
      for (const level of LEVELS) {
        const named = await (await evaluate(tree, { params: { level, levels } })).get();
        expect(named, `${level} in ${levels.join(", ")}`).toBe(
          currentLevels(levels).includes(level),
        );
      }
    }
  });
});
