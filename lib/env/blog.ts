/**
 * Whether this build shows the blog (decision 0041): the site's one switch for it, SHOW_BLOG, off
 * unless it was "true" when the site was built. While it's off, every blog page answers 404 and
 * nothing links to one. The posts and the Studio's part for them stay.
 *
 * next.config.ts writes the value into the build, for pages and browser code alike, so a page made
 * by the build and one made at request time always agree. Tests set BLOG_SHOWN themselves.
 */
export function blogIsShown(): boolean {
  // Spelled out in full, so the build can replace it with its value.
  return process.env.BLOG_SHOWN === "true";
}

/**
 * Whether `href` leads to the blog while it's hidden: a path on this site (/blog/fall-fest-recap),
 * or the same with the site's own address in front, as people copy it from their browser.
 */
export function leadsToHiddenBlog(href: string): boolean {
  if (blogIsShown()) return false;
  const site = process.env.SITE_ORIGIN;
  const path = site && href.startsWith(`${site}/`) ? href.slice(site.length) : href;
  return /^\/blog(?:[/?#]|$)/i.test(path);
}
