import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFooterNav,
  buildMainNav,
  isCurrentPage,
  isInSection,
  renewListingPath,
  safeHref,
  telHref,
  type MenuEntry,
} from "./navigation";

const MENU: MenuEntry[] = [
  { label: "About & Volunteer", href: "/about-and-volunteer", placement: "main" },
  { label: "Blues Challenge 2027", href: "/blues-challenge", placement: "events" },
  { label: "Board", href: "/board", placement: "about" },
  { label: "Venue directory", href: "/venue-directory", placement: "member-resources" },
  { label: "Newsletter archive", href: "/newsletter-archive", placement: "footer" },
  { label: "Festival site", href: "https://festival.example.org/", placement: "main" },
];

/** As a build with SHOW_BLOG=true has it. Without this, the blog is hidden (decision 0041). */
const showBlog = () => vi.stubEnv("BLOG_SHOWN", "true");
afterEach(() => vi.unstubAllEnvs());

describe("buildMainNav", () => {
  it("always has the site's main sections, in this order", () => {
    expect(buildMainNav([])).toEqual([
      { kind: "link", label: "Events", href: "/events" },
      { kind: "link", label: "Artist Directory", href: "/artists" },
      { kind: "link", label: "Classifieds", href: "/classifieds" },
      { kind: "link", label: "Sponsors", href: "/sponsors" },
      { kind: "link", label: "Donate", href: "/donate" },
    ]);
  });

  it("adds editors' entries: main-menu ones after Sponsors, the rest in their groups", () => {
    expect(buildMainNav(MENU)).toEqual([
      {
        kind: "group",
        label: "Events",
        links: [
          { label: "Events calendar", href: "/events" },
          { label: "Blues Challenge 2027", href: "/blues-challenge" },
        ],
      },
      { kind: "link", label: "Artist Directory", href: "/artists" },
      { kind: "link", label: "Classifieds", href: "/classifieds" },
      { kind: "link", label: "Sponsors", href: "/sponsors" },
      { kind: "link", label: "About & Volunteer", href: "/about-and-volunteer" },
      { kind: "link", label: "Festival site", href: "https://festival.example.org/" },
      { kind: "group", label: "About", links: [{ label: "Board", href: "/board" }] },
      {
        kind: "group",
        label: "Member Resources",
        links: [{ label: "Venue directory", href: "/venue-directory" }],
      },
      { kind: "link", label: "Donate", href: "/donate" },
    ]);
  });

  it("has the blog after Events while it's shown", () => {
    showBlog();
    expect(buildMainNav([]).slice(0, 3)).toEqual([
      { kind: "link", label: "Events", href: "/events" },
      { kind: "link", label: "Blog", href: "/blog" },
      { kind: "link", label: "Artist Directory", href: "/artists" },
    ]);
  });
});

describe("buildFooterNav", () => {
  it("puts editors' footer entries under Explore, after Events and Classifieds", () => {
    expect(buildFooterNav(MENU)).toEqual([
      {
        heading: "Explore",
        links: [
          { label: "Events", href: "/events" },
          { label: "Classifieds", href: "/classifieds" },
          { label: "Newsletter archive", href: "/newsletter-archive" },
        ],
      },
      {
        heading: "Support",
        links: [
          { label: "Membership", href: "/join" },
          { label: "Donate", href: "/donate" },
          { label: "Sponsor", href: "/sponsors" },
        ],
      },
    ]);
  });

  it("has the blog after Events while it's shown", () => {
    showBlog();
    expect(buildFooterNav([])[0]?.links).toEqual([
      { label: "Events", href: "/events" },
      { label: "Blog", href: "/blog" },
      { label: "Classifieds", href: "/classifieds" },
    ]);
  });
});

describe("current page and section", () => {
  it("matches the exact page only for the current page", () => {
    expect(isCurrentPage("/blog", "/blog")).toBe(true);
    expect(isCurrentPage("/blog", "/blog/fall-fest-recap")).toBe(false);
    expect(isCurrentPage("/blog", null)).toBe(false);
  });

  it("counts pages under a link as its section, but never the home page", () => {
    expect(isInSection("/blog", "/blog/fall-fest-recap")).toBe(true);
    expect(isInSection("/blog", "/blog")).toBe(true);
    expect(isInSection("/blog", "/blogroll")).toBe(false);
    expect(isInSection("/", "/blog")).toBe(false);
    expect(isInSection("https://example.org/blog", "/blog")).toBe(false);
    expect(isInSection("/blog", null)).toBe(false);
  });
});

describe("safeHref", () => {
  it.each([
    ["/events", "/events"],
    [" /events?month=12#list ", "/events?month=12#list"],
    ["https://festival.example.org/tickets", "https://festival.example.org/tickets"],
    ["http://example.org", "http://example.org/"],
    ["mailto:info@example.org", "mailto:info@example.org"],
    ["tel:+1 (479) 555-0100", "tel:+14795550100"],
  ])("accepts %j", (value, expected) => {
    expect(safeHref(value)).toBe(expected);
  });

  it.each([
    "",
    "events",
    "//evil.example",
    "/\\evil.example",
    "/ events",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "ftp://example.org/file",
    "https://localhost/",
    "mailto:nobody",
    "tel:555",
  ])("refuses %j", (value) => {
    expect(safeHref(value)).toBeNull();
  });

  it("refuses the blog while it's hidden, so no link an editor made leads there", () => {
    expect(safeHref(" /blog/fall-fest-recap ")).toBeNull();
    showBlog();
    expect(safeHref(" /blog/fall-fest-recap ")).toBe("/blog/fall-fest-recap");
  });
});

describe("telHref", () => {
  it("keeps the digits and a leading plus", () => {
    expect(telHref("(479) 555-0100")).toBe("tel:4795550100");
    expect(telHref("+1 479.555.0100")).toBe("tel:+14795550100");
  });

  it("refuses something too short to be a phone number", () => {
    expect(telHref("555-01")).toBeNull();
    expect(telHref("")).toBeNull();
  });
});

describe("renewListingPath", () => {
  it("opens My listings at the listing, with its id as a query parameter", () => {
    expect(renewListingPath("00000000-0000-4000-8940-000000000001")).toBe(
      "/account/listings?renew=00000000-0000-4000-8940-000000000001",
    );
    expect(renewListingPath("a b&c")).toBe("/account/listings?renew=a%20b%26c");
  });
});
