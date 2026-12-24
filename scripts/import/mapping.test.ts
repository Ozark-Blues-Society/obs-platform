// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_MAPPING } from "./cli.mts";
import { parseCsv } from "./csv.mts";
import { otherMapping, SAMPLE_TEXT } from "./fixtures/sample.mts";
import { MappingError, parseMapping, resolveColumns, type Mapping } from "./mapping.mts";

const defaults = (): Mapping => parseMapping(readFileSync(DEFAULT_MAPPING, "utf8"));

const withChange = (change: (config: Record<string, unknown>) => void) => {
  const config = JSON.parse(readFileSync(DEFAULT_MAPPING, "utf8")) as Record<string, unknown>;
  change(config);
  return JSON.stringify(config);
};

describe("the default mapping", () => {
  it("reads the Society's export: its columns, and no level until Parker confirms one", () => {
    const mapping = defaults();
    const { index, missing, duplicated } = resolveColumns(parseCsv(SAMPLE_TEXT).header, mapping);
    expect(index).toEqual({
      memberNumber: 0,
      lastName: 1,
      firstName: 2,
      phone: [12, 11],
      email: 13,
      memberType: 14,
      household: 16,
      expiresOn: 17,
    });
    expect([missing, duplicated]).toEqual([[], []]);
    expect(Object.keys(mapping.levels)).toHaveLength(10);
    expect(new Set(Object.values(mapping.levels))).toEqual(new Set([null]));
  });

  it("has no field for staff notes", () => {
    const mapping = defaults();
    expect(Object.keys(mapping.columns)).not.toContain("notes");
    expect(Object.values(mapping.columns).flat().join(" ")).not.toMatch(/note|comment/i);
  });
});

describe("parseMapping", () => {
  it("says what's wrong with a config, field by field", () => {
    const problems = (json: string) => {
      try {
        parseMapping(json);
      } catch (cause) {
        expect(cause).toBeInstanceOf(MappingError);
        return (cause as Error).message;
      }
      throw new Error("parsed");
    };
    expect(problems("{")).toMatch(/^The mapping config isn't valid JSON/);
    const columns = (config: Record<string, unknown>) => config.columns as Record<string, unknown>;
    expect(problems(withChange((config) => delete columns(config).email))).toContain(
      "columns.email:",
    );
    expect(problems(withChange((config) => (columns(config).notes = "Notes")))).toContain(
      "columns:",
    );
    expect(problems(withChange((config) => (config.colums = {})))).toContain("(top):");
    expect(problems(withChange((config) => (config.levels = { Family: "family" })))).toContain(
      "levels.Family:",
    );
    expect(problems(withChange((config) => (config.levels = {})))).toContain("levels:");
    expect(problems(withChange((config) => (config.dateFormat = "M/D/YY")))).toContain(
      "dateFormat:",
    );
    expect(problems(withChange((config) => (columns(config).phone = [])))).toContain(
      "columns.phone:",
    );
  });

  it("takes yes values from the config, or the usual ones", () => {
    expect(defaults().yes).toEqual(["Yes", "Y", "True", "1"]);
    expect(parseMapping(withChange((config) => (config.yes = ["X"]))).yes).toEqual(["X"]);
  });
});

describe("resolveColumns", () => {
  it("finds the columns whatever their case and spacing, phones in the config's order", () => {
    const header = [
      "home phone",
      " EMAIL ",
      "Member  Type",
      "Expiration Date",
      "Notes",
      "Cell Phone",
      "",
    ];
    const columns = resolveColumns(header, otherMapping());
    expect(columns.index).toEqual({ email: 1, memberType: 2, expiresOn: 3, phone: [5, 0] });
    expect(columns.read).toEqual([
      "home phone",
      " EMAIL ",
      "Member  Type",
      "Expiration Date",
      "Cell Phone",
    ]);
    expect(columns.unmapped).toEqual(["Notes"]);
    expect(columns.missing.map(({ field, column }) => `${field}: ${column}`)).toEqual([
      "memberNumber: Member Number",
      "firstName: First Name",
      "lastName: Last Name",
      "phone: Work Phone",
      "joinedOn: Date Joined",
      "autoRenew: Auto Renew",
    ]);
    expect(columns.duplicated).toEqual([]);
  });

  it("notes a mapped column the file has twice", () => {
    expect(resolveColumns(["Email", "Member Type", "Email"], otherMapping()).duplicated).toEqual([
      "Email",
    ]);
  });
});
