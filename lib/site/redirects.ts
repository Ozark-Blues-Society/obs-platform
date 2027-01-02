// next.config.ts loads this file before the app is built, so it imports nothing (path aliases
// such as "@/" aren't set up there): the destinations are written out, and a test checks that each
// is one of the site's pages.

/** One old address and where its page lives now. */
export type OldAddress = {
  /** The old site's path, from the first "/": `/about-us`. Letter case doesn't matter. */
  readonly source: string;
  /** This site's path for the same thing, such as `/join`, or a full address on another site. */
  readonly destination: string;
};

/**
 * The redirects map (backlog P-7; the scope's "redirects from old URLs"): the Society's old website
 * addresses, each sent on to where its page lives now, so saved links and search results keep
 * working after launch. next.config.ts serves them as permanent redirects (308), before any page
 * or the Studio pages' `/<web address>` route, on Netlify and on Vercel alike.
 *
 * PLACEHOLDERS (decision 0027): the old site's list of addresses hasn't come yet (the board still
 * owes what must carry over: docs/spec/board-decisions.md, "Current website"). Until it does, these
 * are addresses a site like the old one often has, sent to the pages that replace them. Replace
 * them with the old site's real addresses. Each first part (`/about-us`) is also reserved for this
 * map, so no page in the Studio can take an address that only redirects (sanity/schemas/options.ts).
 * Addresses on another host, such as the old membership service's, can't be redirected from here.
 */
export const OLD_ADDRESSES: readonly OldAddress[] = [
  { source: "/home", destination: "/" },
  { source: "/contact-us", destination: "/contact" },
  { source: "/membership", destination: "/join" },
  { source: "/calendar", destination: "/events" },
  { source: "/news", destination: "/blog" },
];

/** The first part of each old address, which no page in the Studio may use. */
export const OLD_ADDRESS_SLUGS: readonly string[] = [
  ...new Set(OLD_ADDRESSES.map(({ source }) => source.split("/")[1]?.toLowerCase() ?? "")),
].filter(Boolean);

/**
 * The map as next.config.ts's `redirects()` returns it. While the blog is hidden (decision 0041), an
 * old address that leads to it goes to the home page instead. That redirect is temporary (307):
 * browsers remember a permanent one, and would skip the blog once it's back.
 */
export function oldAddressRedirects(blogIsShown: boolean) {
  return OLD_ADDRESSES.map(({ source, destination }) =>
    blogIsShown || !/^\/blog(?:\/|$)/.test(destination)
      ? { source, destination, permanent: true }
      : { source, destination: "/", permanent: false },
  );
}
