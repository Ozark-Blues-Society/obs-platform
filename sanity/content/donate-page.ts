// What the Donate page (backlog P-6) reads from Site settings: the sentence under its title, the
// impact copy beside the form, the address of the Society's Zeffy donation form, and its donation
// link on PayPal (decision 0041). All four are public. Like the home page's and the Join page's
// settings (./home-page.ts, ./join-page.ts), the answer is cached, one entry per perspective, and
// Sanity Live refreshes it when editors publish.
//
// An empty sentence shows the built-in one (DONATE_PAGE_TEXT). Empty impact copy, or no form address
// the site accepts, leaves the page to show its marked placeholders. Until Site settings exists, or
// with no Sanity project, that's the whole page. Without a PayPal link the site accepts, the page
// doesn't mention PayPal. If Sanity can't be reached, the page says the form can't be shown right
// now, and a retry follows within minutes.
//
// The query lists the fields it reads, so it never sends a member perk code (they're read only in
// ./member-perks.ts).
import "server-only";
import { cacheLife } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { defineQuery, stegaClean, type PortableTextBlock } from "next-sanity";
import { payPalLink } from "@/lib/donate/paypal-link";
import { zeffyForm, type ZeffyForm } from "@/lib/join/zeffy-form";
import { richTextBody } from "@/lib/pages/blocks";
import { DONATE_PAGE_TEXT } from "../schemas/donate-page-text";
import { isConfigured } from "../env";
import { getDynamicFetchOptions, sanityFetch, type DynamicFetchOptions } from "../live";

export const DONATE_PAGE_QUERY = defineQuery(`*[_id == "siteSettings"][0]{
  donateIntro, donateImpact, donationFormUrl, paypalDonationUrl
}`);

export type DonatePageSettings = {
  /** The sentence under the page's title. */
  intro: string;
  /** What gifts pay for, as the editors wrote it: empty until they do. */
  impact: PortableTextBlock[];
  /** The donation form, once an editor has entered a Zeffy address the site accepts. */
  form?: ZeffyForm;
  /** The Society's donation link on PayPal, once an editor has entered one the site accepts. */
  paypalUrl?: string;
  /** Sanity couldn't be reached: the impact copy and the form may exist but couldn't be loaded. */
  unavailable?: true;
};

/** What the page shows with nothing from the Studio: the built-in sentence and its placeholders. */
export const DEFAULT_DONATE_PAGE: DonatePageSettings = {
  intro: DONATE_PAGE_TEXT.intro,
  impact: [],
};

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
// Text people read keeps a preview's invisible edit markers, so it isn't trimmed: trim() would also
// cut the markers' characters. The two addresses, which the site acts on, are cleaned.
const text = (value: unknown): string | undefined =>
  typeof value === "string" && stegaClean(value).trim() !== "" ? value : undefined;
const plain = (value: unknown): string =>
  typeof value === "string" ? stegaClean(value).trim() : "";

/** Turns the query result into the page's settings: see the top of this file. */
export function parseDonatePageSettings(data: unknown): DonatePageSettings {
  const settings = fields(data);
  const form = zeffyForm(plain(settings?.donationFormUrl));
  const paypalUrl = payPalLink(plain(settings?.paypalDonationUrl));
  return {
    intro: text(settings?.donateIntro) ?? DEFAULT_DONATE_PAGE.intro,
    impact: richTextBody(settings?.donateImpact),
    ...(form && { form }),
    ...(paypalUrl && { paypalUrl }),
  };
}

/** The Donate page's settings for this perspective: see the top of this file. */
export async function getDonatePageSettings({
  perspective,
  stega,
}: DynamicFetchOptions): Promise<DonatePageSettings> {
  "use cache";
  if (!isConfigured) return DEFAULT_DONATE_PAGE;
  try {
    const { data } = await sanityFetch({ query: DONATE_PAGE_QUERY, perspective, stega });
    return parseDonatePageSettings(data);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Loading the Donate page's settings from Sanity failed.", error);
    cacheLife("minutes");
    return { ...DEFAULT_DONATE_PAGE, unavailable: true };
  }
}

/**
 * The Donate page's settings: published ones, or drafts in a preview. It reads the request, so call
 * it inside a <Suspense> boundary.
 */
export async function loadDonatePageSettings(): Promise<DonatePageSettings> {
  // At request time, from the cache: a page prerendered at build time would keep whatever the
  // build could read (nothing, in CI) until the entry expired.
  await connection();
  return getDonatePageSettings(await getDynamicFetchOptions());
}
