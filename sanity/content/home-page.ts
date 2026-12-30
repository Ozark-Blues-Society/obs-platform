// What the home page (backlog P-1) reads from Site settings: the words and the photo at the top of
// the page, the page its About section shows, and the sentence in its membership band. Everything
// else on the page fills itself from the calendar, the blog and the sponsors. These fields are
// public. Of the About page, the query takes only its web address: the page itself is read through
// its members-only rules (components/home/home-page.tsx). Like the Join page's settings
// (./join-page.ts), the answer is cached, one entry per perspective, and Sanity Live refreshes it
// when editors publish. A field left empty shows the board's approved words (HOME_PAGE_TEXT), and so
// does the whole page until Site settings exists, with no Sanity project, or if Sanity can't be
// reached, when a retry follows within minutes.
//
// The query lists the fields it reads, so it never sends a member perk code (they're read only in
// ./member-perks.ts).
import "server-only";
import { cacheLife } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { defineQuery, stegaClean } from "next-sanity";
import { blockPhoto, type BlockPhoto } from "@/lib/pages/blocks";
import { HOME_PAGE_TEXT } from "../schemas/home-page-text";
import { isConfigured } from "../env";
import { getDynamicFetchOptions, sanityFetch, type DynamicFetchOptions } from "../live";

export const HOME_PAGE_QUERY = defineQuery(`*[_id == "siteSettings"][0]{
  homeEyebrow, homeHeadline, homeIntro, homePhoto{ asset, crop, hotspot }, homeMembershipText,
  "homeAboutSlug": homeAboutPage->slug.current, footerText
}`);

export type HomePageSettings = {
  /** The line above the headline. */
  eyebrow: string;
  /** The page's level-1 heading. */
  headline: string;
  /** The sentence or two under the headline. */
  intro: string;
  /** The photo shown faintly behind the headline: decoration, so its alt text is empty. */
  photo?: BlockPhoto;
  /** The web address of the page the About section shows, if editors chose one. */
  aboutSlug?: string;
  /** The footer's sentence about the Society, for the About section while it has no page to show. */
  aboutSentence?: string;
  /** The sentence in the membership band, under the lowest yearly price. */
  membershipText: string;
};

/** What the home page shows with nothing from the Studio: the board's approved words, no photo. */
export const DEFAULT_HOME_PAGE: HomePageSettings = {
  eyebrow: HOME_PAGE_TEXT.eyebrow,
  headline: HOME_PAGE_TEXT.headline,
  intro: HOME_PAGE_TEXT.intro,
  membershipText: HOME_PAGE_TEXT.membership,
};

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
// Text people read keeps a preview's invisible edit markers, so it isn't trimmed: trim() would also
// cut the markers' characters.
const text = (value: unknown): string | undefined =>
  typeof value === "string" && stegaClean(value).trim() !== "" ? value : undefined;

/** Turns the query result into the home page's settings: each empty field gets the approved words. */
export function parseHomePageSettings(data: unknown): HomePageSettings {
  const settings = fields(data);
  const photo = blockPhoto(settings?.homePhoto);
  const aboutSlug = text(settings?.homeAboutSlug);
  const aboutSentence = text(settings?.footerText);
  return {
    eyebrow: text(settings?.homeEyebrow) ?? DEFAULT_HOME_PAGE.eyebrow,
    headline: text(settings?.homeHeadline) ?? DEFAULT_HOME_PAGE.headline,
    intro: text(settings?.homeIntro) ?? DEFAULT_HOME_PAGE.intro,
    membershipText: text(settings?.homeMembershipText) ?? DEFAULT_HOME_PAGE.membershipText,
    ...(photo && { photo: { ...photo, alt: "" } }),
    ...(aboutSlug && { aboutSlug: stegaClean(aboutSlug).trim() }),
    ...(aboutSentence && { aboutSentence }),
  };
}

/** The home page's settings for this perspective: see the top of this file. */
export async function getHomePageSettings({
  perspective,
  stega,
}: DynamicFetchOptions): Promise<HomePageSettings> {
  "use cache";
  if (!isConfigured) return DEFAULT_HOME_PAGE;
  try {
    const { data } = await sanityFetch({ query: HOME_PAGE_QUERY, perspective, stega });
    return parseHomePageSettings(data);
  } catch (error) {
    unstable_rethrow(error);
    console.error(
      "Loading the home page's settings from Sanity failed; showing the built-in words.",
      error,
    );
    cacheLife("minutes");
    return DEFAULT_HOME_PAGE;
  }
}

/**
 * The home page's settings: published ones, or drafts in a preview. It reads the request, so call
 * it inside a <Suspense> boundary.
 */
export async function loadHomePageSettings(): Promise<HomePageSettings> {
  // At request time, from the cache: a page prerendered at build time would keep whatever the
  // build could read (nothing, in CI) until the entry expired.
  await connection();
  return getHomePageSettings(await getDynamicFetchOptions());
}
