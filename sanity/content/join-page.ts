// What the Membership Benefits & Join page (backlog M-4) reads from Site settings: the benefits
// table, the address of the Society's Zeffy membership form, and that of its sponsor form, the
// sponsors' own campaign (decision 0026). All are public. Like the menus (sanity/site-chrome.ts)
// and the sponsors, the answer is cached, one entry per perspective, and Sanity Live refreshes it
// when editors publish. If Sanity can't be reached, the page shows the levels without their
// benefits or a form, and a retry follows within minutes. Until Site settings exists (or with no
// Sanity project), the benefits are the board's table, which Site settings starts with.
//
// The query lists the fields it reads, so it never sends a member perk code (they're read only in
// ./member-perks.ts).
import "server-only";
import { cacheLife } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { defineQuery, stegaClean } from "next-sanity";
import { zeffyForm, type ZeffyForm } from "@/lib/join/zeffy-form";
import type { BenefitRow } from "@/lib/join/benefits";
import { isMembershipLevel } from "@/lib/members/access";
import { BOARD_BENEFITS } from "../schemas/board-benefits";
import { isConfigured } from "../env";
import { getDynamicFetchOptions, sanityFetch, type DynamicFetchOptions } from "../live";
import { currentLevels } from "./stored-levels";

export const JOIN_PAGE_QUERY = defineQuery(`*[_id == "siteSettings"][0]{
  membershipBenefits[]{ _key, benefit, levels },
  membershipFormUrl,
  sponsorFormUrl
}`);

export type JoinPageSettings = {
  /** The benefits table, in the editors' order. */
  benefits: BenefitRow[];
  /** The membership form, once an editor has entered a Zeffy address the site accepts. */
  form?: ZeffyForm;
  /** The sponsor form, where the Sponsor card's Join goes, once an editor has entered its address. */
  sponsorForm?: ZeffyForm;
  /** Sanity couldn't be reached: the benefits and the form may exist but couldn't be loaded. */
  unavailable?: true;
};

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
// Text people read keeps a preview's invisible edit markers, so it isn't trimmed: trim() would also
// cut the markers' characters. Values the site acts on are cleaned.
const text = (value: unknown): string | undefined =>
  typeof value === "string" && stegaClean(value).trim() !== "" ? value : undefined;
const plain = (value: unknown): string =>
  typeof value === "string" ? stegaClean(value).trim() : "";

/** The board's benefits table (board decisions §1), which Site settings starts with. */
const BOARD_BENEFIT_ROWS: BenefitRow[] = BOARD_BENEFITS.map(({ _key, benefit, levels }) => ({
  key: _key,
  text: benefit,
  levels,
}));

/**
 * Turns the query result into the page's settings, skipping incomplete benefit rows. No Site
 * settings document gives the board's table.
 */
export function parseJoinPageSettings(data: unknown): JoinPageSettings {
  const settings = fields(data);
  if (!settings) return { benefits: BOARD_BENEFIT_ROWS };
  const rows = Array.isArray(settings.membershipBenefits) ? settings.membershipBenefits : [];
  const benefits = rows.flatMap((item: unknown): BenefitRow[] => {
    const row = fields(item);
    const key = plain(row?._key);
    const benefit = text(row?.benefit);
    const stored = Array.isArray(row?.levels) ? row.levels.map(plain) : [];
    const levels = currentLevels(stored).filter(isMembershipLevel);
    return key && benefit && levels.length > 0 ? [{ key, text: benefit, levels }] : [];
  });
  const form = zeffyForm(plain(settings.membershipFormUrl));
  const sponsorForm = zeffyForm(plain(settings.sponsorFormUrl));
  return { benefits, ...(form && { form }), ...(sponsorForm && { sponsorForm }) };
}

/** The Join page's settings for this perspective: see the top of this file. */
export async function getJoinPageSettings({
  perspective,
  stega,
}: DynamicFetchOptions): Promise<JoinPageSettings> {
  "use cache";
  if (!isConfigured) return { benefits: BOARD_BENEFIT_ROWS };
  try {
    const { data } = await sanityFetch({ query: JOIN_PAGE_QUERY, perspective, stega });
    return parseJoinPageSettings(data);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the Join page's settings from Sanity failed.", error);
    cacheLife("minutes");
    return { benefits: [], unavailable: true };
  }
}

/**
 * The Join page's settings: published ones, or drafts in a preview. It reads the request, so call
 * it inside a <Suspense> boundary.
 */
export async function loadJoinPageSettings(): Promise<JoinPageSettings> {
  // At request time, from the cache: a page prerendered at build time would keep whatever the
  // build could read (nothing, in CI) until the entry expired.
  await connection();
  return getJoinPageSettings(await getDynamicFetchOptions());
}
