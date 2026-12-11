import { randomBytes } from "node:crypto";
import type { TestInfo } from "@playwright/test";

/** The letters that stand for the hex digits 0 to 9: a letter of its own for each. */
const DIGIT_LETTERS = "ghijklmnop";

/**
 * A last name of a test's own, for the members it makes: "Zz", the project's name, then 3 random
 * bytes in hex with each digit 0-9 written as a letter of its own (g-p). Letters only, so the
 * member list's search finds it as one word, and still all 24 random bits: two draws match about
 * once in 16.8 million. (Writing every digit as "q" left 117,649 possible names, and two draws
 * matched about once in 200, so two members of one spec could share a name: op-3ad.28.)
 */
export function lastNameOf(testInfo: TestInfo): string {
  const letters = randomBytes(3)
    .toString("hex")
    .replace(/\d/g, (digit) => DIGIT_LETTERS[Number(digit)]);
  return `Zz${testInfo.project.name}${letters}`;
}
