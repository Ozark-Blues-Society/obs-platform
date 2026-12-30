// The site's menus (backlog D-2): the sections every visitor needs, from the approved concept
// (docs/design/prototype.html), plus the pages and links editors put in a menu in the Studio
// (a page's "Show in menu", and "Other menu links" in Site settings; see sanity/site-chrome.ts).
import { blogIsShown, leadsToHiddenBlog } from "@/lib/env/blog";
import { BLOG_PATH, EVENTS_PATH } from "@/sanity/paths";

export const SPONSORS_PATH = "/sponsors";
export const DONATE_PATH = "/donate";
/** How to reach the Society (P-7), where every email's footer sends people (decision 0005). */
export const CONTACT_PATH = "/contact";
export const PRIVACY_PATH = "/privacy";
export const TERMS_PATH = "/terms";
/** Membership Benefits & Join (M-4). */
export const JOIN_PATH = "/join";
/** The Join page's Sponsor section, where the Sponsors page sends people. */
export const JOIN_AS_SPONSOR_PATH = `${JOIN_PATH}#sponsor`;
export const SIGN_IN_PATH = "/sign-in";
export const ACCOUNT_PATH = "/account";
/** The public classified listings (K-3, Launch 2), which the listing emails link to as well. */
export const CLASSIFIEDS_PATH = "/classifieds";
/** The public Artist Directory: the Society's Artist members and how to book them (decision 0041). */
export const ARTISTS_PATH = "/artists";
/** A member's own listings and their statuses (K-4), part of My Account (architecture.md). */
export const MY_LISTINGS_PATH = `${ACCOUNT_PATH}/listings`;
/** Post a listing (K-1): the form for active members. The classifieds (K-3) link here too. */
export const NEW_LISTING_PATH = `${MY_LISTINGS_PATH}/new`;

/** An Artist member's listing for the public Artist Directory (decision 0041): its form. */
export const ARTIST_LISTING_PATH = `${ACCOUNT_PATH}/artist-listing`;

/**
 * Submit a gig (N-1, decisions 0003 and 0041): the form for active members, part of My Account.
 */
export const NEW_GIG_PATH = `${ACCOUNT_PATH}/gigs/new`;

/**
 * Add an event (V-4, decision 0030): the same form for the director of the venue with this Sanity
 * ID, which is where the event is.
 */
export function newVenueEventPath(venueId: string): string {
  return `${ACCOUNT_PATH}/venues/${encodeURIComponent(venueId)}/events/new`;
}

/** My listings, open at one listing's Renew button: where the 5-day reminder (K-4) links. */
export function renewListingPath(listingId: string): string {
  return `${MY_LISTINGS_PATH}?renew=${encodeURIComponent(listingId)}`;
}

export type NavLink = { label: string; href: string };

/** A menu item: a link, or a labeled group of links that opens from the header. */
export type NavItem =
  ({ kind: "link" } & NavLink) | { kind: "group"; label: string; links: NavLink[] };

/** The menus an editor can choose (MENU_PLACEMENTS in sanity/schemas/options.ts, minus "none"). */
export const MENU_PLACEMENTS = ["main", "events", "about", "member-resources", "footer"] as const;
export type MenuPlacement = (typeof MENU_PLACEMENTS)[number];

/** A page or link an editor put in a menu, in the order it appears there. */
export type MenuEntry = NavLink & { placement: MenuPlacement };

const link = (label: string, href: string): NavItem => ({ kind: "link", label, href });

/**
 * The header's menu. Events, Artist Directory, Classifieds, Sponsors and Donate are always there, and
 * Blog while the blog is shown (lib/env/blog.ts). Editors' "Main menu" entries follow Sponsors, and
 * About and Member Resources appear once something is in them. Events becomes a group, led by the
 * calendar, when an editor puts a page under it.
 */
export function buildMainNav(menu: readonly MenuEntry[]): NavItem[] {
  const entries = (placement: MenuPlacement): NavLink[] =>
    menu
      .filter((entry) => entry.placement === placement)
      .map(({ label, href }) => ({ label, href }));
  const group = (label: string, links: NavLink[]): NavItem[] =>
    links.length > 0 ? [{ kind: "group", label, links }] : [];

  const underEvents = entries("events");
  return [
    underEvents.length > 0
      ? {
          kind: "group",
          label: "Events",
          links: [{ label: "Events calendar", href: EVENTS_PATH }, ...underEvents],
        }
      : link("Events", EVENTS_PATH),
    ...(blogIsShown() ? [link("Blog", BLOG_PATH)] : []),
    link("Artist Directory", ARTISTS_PATH),
    link("Classifieds", CLASSIFIEDS_PATH),
    link("Sponsors", SPONSORS_PATH),
    ...entries("main").map((entry) => link(entry.label, entry.href)),
    ...group("About", entries("about")),
    ...group("Member Resources", entries("member-resources")),
    link("Donate", DONATE_PATH),
  ];
}

/**
 * The footer's link columns. Editors' "Footer" entries follow Events, Blog (while it's shown) and
 * Classifieds under Explore.
 */
export function buildFooterNav(
  menu: readonly MenuEntry[],
): { heading: string; links: NavLink[] }[] {
  return [
    {
      heading: "Explore",
      links: [
        { label: "Events", href: EVENTS_PATH },
        ...(blogIsShown() ? [{ label: "Blog", href: BLOG_PATH }] : []),
        { label: "Classifieds", href: CLASSIFIEDS_PATH },
        ...menu
          .filter((entry) => entry.placement === "footer")
          .map(({ label, href }) => ({ label, href })),
      ],
    },
    {
      heading: "Support",
      links: [
        { label: "Membership", href: JOIN_PATH },
        { label: "Donate", href: DONATE_PATH },
        { label: "Sponsor", href: SPONSORS_PATH },
      ],
    },
  ];
}

/** The links along the bottom of the footer, on every page: Contact and the two legal pages. */
export const FOOTER_BOTTOM_LINKS: readonly NavLink[] = [
  { label: "Contact", href: CONTACT_PATH },
  { label: "Privacy policy", href: PRIVACY_PATH },
  { label: "Terms of use", href: TERMS_PATH },
];

/**
 * The pages the code builds that everyone can open, as sitemap.xml lists them (app/sitemap.ts),
 * which leaves the blog out while it's hidden.
 */
export const BUILT_IN_PAGES: readonly string[] = [
  "/",
  EVENTS_PATH,
  BLOG_PATH,
  SPONSORS_PATH,
  JOIN_PATH,
  DONATE_PATH,
  ARTISTS_PATH,
  CLASSIFIEDS_PATH,
  CONTACT_PATH,
  PRIVACY_PATH,
  TERMS_PATH,
];

/** True when `href` is the page at `pathname`. */
export function isCurrentPage(href: string, pathname: string | null): boolean {
  return pathname !== null && href === pathname;
}

/** True when `pathname` is `href` or a page under it, such as a post under /blog. */
export function isInSection(href: string, pathname: string | null): boolean {
  if (pathname === null || !href.startsWith("/") || href === "/") return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * `value` if it's safe to put in a link: a path on this site (/events), an http(s) web address,
 * mailto: or tel:, the forms the Studio accepts (hrefRule in sanity/schemas/validation.ts).
 * Content can reach the dataset without the Studio's checks, so the site checks again. Anything
 * else, such as javascript: or //elsewhere.example, gives null. So does the blog while it's hidden,
 * whatever an editor linked before.
 */
export function safeHref(value: string): string | null {
  const href = value.trim();
  if (leadsToHiddenBlog(href)) return null;
  if (/^\/(?![/\\])[^\s\\]*$/.test(href)) return href;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(href)) return href;
  if (/^tel:\+?[\d\s().-]{7,}$/i.test(href)) return telHref(href.slice("tel:".length));
  try {
    const url = new URL(href);
    if ((url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".")) {
      return url.href;
    }
  } catch {
    // Not a URL.
  }
  return null;
}

/** A tel: link for a phone number as people write it: "(479) 555-0100" → "tel:4795550100". */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return digits.replace("+", "").length >= 7 ? `tel:${digits}` : null;
}
