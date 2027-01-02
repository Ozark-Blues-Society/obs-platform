// Server-side Sanity access: the client that reads content, and Sanity Live for cached pages and
// previews. It imports next/headers, so Next.js refuses to bundle it into browser code.
import { cacheLife } from "next/cache";
import { cookies, draftMode } from "next/headers";
import { createClient } from "next-sanity";
import { defineLive, resolvePerspectiveFromCookies, type LivePerspective } from "next-sanity/live";
import { serverEnv } from "@/lib/env/server";
import { apiVersion, dataset, projectId, studioBasePath } from "./env";

const env = serverEnv("SANITY_API_READ_TOKEN", "SANITY_API_HOST_STAND_IN");

// A Viewer token for the dataset. Decision 0001 makes the datasets private, so every read needs
// it, published content included. A server-only variable: Next.js never sends it to the browser.
const readToken = env.SANITY_API_READ_TOKEN;

export const hasReadToken = readToken !== undefined;

// End-to-end tests only: the address of a local stand-in for Sanity's API
// (e2e/support/sanity-stand-in.mts), so pages can show content in CI without a Sanity project.
// lib/env accepts only a loopback address, so a mistake can't send the read token anywhere else.
// SANITY_API_HOST_STAND_IN stays unset everywhere else.
const standInHost = env.SANITY_API_HOST_STAND_IN;

export const client = createClient({
  projectId,
  dataset,
  apiVersion,
  useCdn: true,
  ...(standInHost ? { apiHost: standInHost, useProjectHostname: false } : {}),
  perspective: "published",
  token: readToken,
  // In draft mode, text carries invisible markers so editors can click it to edit it.
  stega: { studioUrl: studioBasePath },
});

const live = defineLive({
  client,
  serverToken: readToken ?? false,
  // Never send a token to the browser: anyone holding a shared preview link would get read access
  // to the whole private dataset, members-only content included (decision 0001). <SanityLive>
  // follows published changes without one, and the Presentation tool refreshes the preview on
  // every draft edit (app/(site)/draft-mode/visual-editing.tsx).
  browserToken: false,
  strict: true,
});

export const { SanityLive } = live;

/**
 * How long a page waits for Sanity, the client's retries included. Everyone who asks for the same
 * content shares one read, so an answer that never came would hold them all until the client gave
 * up, after 5 minutes.
 */
export const SANITY_TIMEOUT_MS = 10_000;

/**
 * Reads from Sanity inside a "use cache" function, or fails after SANITY_TIMEOUT_MS. A read that
 * fails isn't cached, so the next visit asks again.
 *
 * The site shows an answer for a minute at most, then asks again. next-sanity's own limit is a
 * year, and only an open page tells the site to drop what an editor changed
 * (./refresh-content.ts), so without a limit a change published while nobody has the site open
 * would wait for the next deploy. A page made members-only would stay public until then.
 */
export const sanityFetch = withLimits(live.sanityFetch, () => cacheLife("minutes"));

/** How long the menus and footer can show an old version: see sanityFetchForMenus. */
export const MENUS_REVALIDATE_S = 15 * 60;
export const MENUS_EXPIRE_S = 60 * 60;

/**
 * The same, for the menus and footer only, which are kept for 15 minutes. They are in the
 * ready-made part of every page, and each page is made again on the first visit after they run out,
 * which uses Netlify's monthly credits: every minute would cost far more than every 15
 * (docs/performance.md, "Published changes"). That visit still gets the old menus, unless the page
 * is over an hour old: then it waits for the new ones. A page can also be made again with menus the
 * server read up to 15 minutes before, so an old menu can last about half an hour.
 */
export const sanityFetchForMenus = withLimits(live.sanityFetch, () =>
  cacheLife({ revalidate: MENUS_REVALIDATE_S, expire: MENUS_EXPIRE_S }),
);

function withLimits<Read extends (...args: never[]) => Promise<unknown>>(
  read: Read,
  setLife: () => void,
): Read {
  const limited = async (...args: Parameters<Read>) => {
    setLife();
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Sanity didn't answer within ${SANITY_TIMEOUT_MS / 1000} seconds`)),
        SANITY_TIMEOUT_MS,
      );
    });
    try {
      return await Promise.race([read(...args), limit]);
    } finally {
      clearTimeout(timer);
    }
  };
  return limited as Read;
}

export type DynamicFetchOptions = { perspective: LivePerspective; stega: boolean };

/**
 * What this request should see: published content, or drafts while draft mode is on (live preview
 * in the Studio, or a shared preview link). Call it outside "use cache" and pass the result into
 * the cached component that calls sanityFetch.
 */
export async function getDynamicFetchOptions(): Promise<DynamicFetchOptions> {
  const { isEnabled } = await draftMode();
  if (!isEnabled) {
    return { perspective: "published", stega: false };
  }
  const perspective = await resolvePerspectiveFromCookies({ cookies: await cookies() });
  return { perspective: perspective ?? "drafts", stega: true };
}
