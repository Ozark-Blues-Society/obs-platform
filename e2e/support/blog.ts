/**
 * The tag on a test that needs the blog, in its title. The site hides the blog unless it's built with
 * SHOW_BLOG=true (decision 0041), so `pnpm test:e2e` leaves these tests out, and
 * `SHOW_BLOG=true pnpm test:e2e` runs only them (playwright.config.ts).
 */
export const BLOG_SHOWN = "@blog-shown";

/** The end of a test's title, for a test of the page at `path`: tagged if it's the blog's. */
export const blogTag = (path: string) => (path.startsWith("/blog") ? ` ${BLOG_SHOWN}` : "");
