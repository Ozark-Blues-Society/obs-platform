import { readFileSync } from "node:fs";
import { DEFAULT_MAPPING } from "../cli.mts";
import { parseMapping, type Mapping } from "../mapping.mts";

/** A made-up export with the columns of the Society's real one. */
export const SAMPLE_FILE = new URL("./clubexpress-sample.csv", import.meta.url).pathname;
export const SAMPLE_TEXT = readFileSync(SAMPLE_FILE, "utf8");

/**
 * The default mapping with levels filled in, as docs/clubexpress-import.md says to do in a copy.
 * The levels are made up for the tests: Parker confirms the real ones. Student has none yet.
 */
export function sampleMapping(): Mapping {
  const config = parseMapping(readFileSync(DEFAULT_MAPPING, "utf8"));
  const levels: Mapping["levels"] = {
    ...config.levels,
    Member: "individual",
    "Musician Member": "artist",
    Family: "individual",
    "Friend of OBS": "sponsor",
    "Board Member": "artist",
  };
  return { ...config, levels };
}

/** For an export with other names, and the two columns the Society's lacks: join date, auto-renew. */
export function otherMapping(change?: (config: Mapping) => void): Mapping {
  const config: Mapping = {
    columns: {
      memberNumber: "Member Number",
      firstName: "First Name",
      lastName: "Last Name",
      email: "Email",
      phone: ["Cell Phone", "Home Phone", "Work Phone"],
      memberType: "Member Type",
      expiresOn: "Expiration Date",
      joinedOn: "Date Joined",
      autoRenew: "Auto Renew",
    },
    dateFormat: "MM/DD/YYYY",
    levels: {
      Individual: "individual",
      Band: "artist",
      Business: "individual",
      Sponsor: "sponsor",
    },
    yes: ["Yes", "Y", "True", "1"],
  };
  change?.(config);
  return config;
}
