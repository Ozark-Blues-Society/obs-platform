import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST_LIST_CONTENT, POST_LIST_ORDER, type PostListItem } from "@/lib/blog/posts";
import type { EventOccurrence } from "@/lib/events/load";
import { PAGE_CONTENT } from "@/lib/pages/blocks";
import type { HomePageSettings } from "@/sanity/content/home-page";
import { HomePage } from "./home-page";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  draftMode: vi.fn(async () => ({ isEnabled: false })),
  loadUpcomingEvents: vi.fn(),
  getGatedItem: vi.fn(),
  listGatedItems: vi.fn(),
  loadHomePageSettings: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
vi.mock("next/headers", () => ({ draftMode: mocks.draftMode }));
// The loaders, tested in lib/events/load.test.ts, sanity/content and sanity/content/home-page.test.ts.
vi.mock("@/lib/events/load", () => ({ loadUpcomingEvents: mocks.loadUpcomingEvents }));
vi.mock("@/sanity/content", () => ({
  getGatedItem: mocks.getGatedItem,
  listGatedItems: mocks.listGatedItems,
}));
vi.mock("@/sanity/content/home-page", () => ({
  loadHomePageSettings: mocks.loadHomePageSettings,
}));
// The signup box's Server Function (lib/newsletter/signup.test.ts tests it).
vi.mock("@/lib/newsletter/signup", () => ({ newsletterSignupAction: () => vi.fn() }));
// The sponsor band reads Sanity itself (./home-sponsors.test.tsx tests it).
vi.mock("./home-sponsors", () => ({
  HomeSponsors: () => <section aria-label="Our sponsors" />,
}));
// next-sanity's <Image> builds Sanity CDN addresses; here it shows what it was given instead.
vi.mock("next-sanity/image", () => ({
  Image: (props: { alt: string; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={props.alt} className={props.className} data-testid="sanity-image" />
  ),
}));

const SETTINGS: HomePageSettings = {
  eyebrow: "Since the first jam",
  headline: "Blues in the hills, every week.",
  intro: "Shows, jams and workshops.",
  photo: { image: { asset: { _ref: "image-Tb9Ew8CXIwaY6R1kjMvI0uRR-1600x900-jpg" } }, alt: "" },
  aboutSlug: "about",
  aboutSentence: "A community nonprofit.",
  membershipText: "Discounts and members-only socials.",
};

const textBlock = (key: string, ...lines: [style: string, text: string][]) => ({
  _type: "textBlock",
  _key: key,
  body: lines.map(([style, text], i) => ({
    _type: "block",
    _key: `${key}-${i}`,
    style,
    markDefs: [],
    children: [{ _type: "span", _key: "s", text, marks: [] }],
  })),
});

const photoBlock = (key: string, alt: string, caption?: string) => ({
  _type: "imageBlock",
  _key: key,
  image: { asset: { _ref: `image-${key}-1600x900-jpg` }, alt },
  caption,
});

/** The Society's About page, as getGatedItem returns it to someone who may see it. */
const ABOUT = {
  _id: "page-about",
  _type: "page",
  slug: "about",
  title: "About",
  visibility: { audience: "everyone", levels: [] },
  access: { allowed: true },
  content: {
    blocks: [
      textBlock(
        "mission",
        ["h2", "Our mission"],
        ["normal", "We keep the blues alive."],
        ["h3", "In the schools"],
      ),
      photoBlock("festival", "The festival crowd", "Photo: a volunteer"),
      textBlock("history", ["normal", "It started with one jam."]),
      photoBlock("jam", "The first jam"),
    ],
  },
};

function occurrence(
  eventId: string,
  startsAt: string,
  fields: Partial<EventOccurrence> = {},
): EventOccurrence {
  return {
    key: `${eventId}@${startsAt}`,
    eventId,
    href: `/events/${eventId}`,
    slug: eventId,
    title: `The ${eventId}`,
    startsAt,
    category: null,
    categoryTitle: null,
    repeats: null,
    membersOnly: false,
    locked: false,
    venue: "Old Mill Music Hall",
    address: null,
    priceText: null,
    memberPrice: null,
    postedBy: "society",
    ...fields,
  };
}

const JAM = occurrence("weekly-jam", "2026-12-09T01:00:00.000Z", { repeats: "weekly" });
const CONCERT = occurrence("concert", "2026-12-10T02:00:00.000Z", { categoryTitle: "Concert" });
const SOCIAL = occurrence("members-social", "2026-12-12T23:00:00.000Z", {
  membersOnly: true,
  locked: true,
  venue: null,
});
const WORKSHOP = occurrence("workshop", "2027-01-09T19:00:00.000Z");
const LATER = occurrence("later-show", "2027-02-01T02:00:00.000Z");

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();

function post(
  slug: string,
  publishedInDays: number,
  fields: { locked?: boolean; excerpt?: string } = {},
): PostListItem {
  return {
    _id: `post-${slug}`,
    _type: "post",
    slug,
    title: `The ${slug}`,
    category: "society-news",
    publishedAt: daysFromNow(publishedInDays),
    visibility: { audience: fields.locked ? "members" : "everyone", levels: [] },
    access: fields.locked ? { allowed: false, reason: "sign-in" } : { allowed: true },
    content: fields.locked ? null : { excerpt: fields.excerpt ?? `The summary of ${slug}.` },
  } as PostListItem;
}

// Latest first, as the blog's query lists them.
const POSTS = [
  post("scheduled", 5),
  post("recap", -1),
  post("members-notes", -3, { locked: true }),
  post("education", -20),
  post("older", -40),
];

beforeEach(() => {
  vi.stubEnv("BLOG_SHOWN", "true");
  vi.stubEnv("MAILERLITE_API_KEY", "a-mailerlite-token");
  mocks.loadHomePageSettings.mockResolvedValue(SETTINGS);
  mocks.loadUpcomingEvents.mockResolvedValue([JAM, CONCERT, SOCIAL, WORKSHOP, LATER]);
  mocks.getGatedItem.mockResolvedValue(ABOUT);
  mocks.listGatedItems.mockResolvedValue(POSTS);
  mocks.draftMode.mockResolvedValue({ isEnabled: false });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const titles = (region: HTMLElement) =>
  within(region)
    .getAllByRole("heading", { level: 3 })
    .map((heading) => heading.textContent);

/** The page's sections, top to bottom, by the names screen readers give them. */
const sectionNames = () =>
  screen
    .getAllByRole("region")
    .map(
      (region) =>
        region.getAttribute("aria-label") ??
        document.getElementById(region.getAttribute("aria-labelledby") ?? "")?.textContent,
    );

describe("HomePage", () => {
  it("shows the Studio's words and photo at the top, with its three calls to action", async () => {
    const { container } = render(await HomePage());

    expect(mocks.connection).toHaveBeenCalled();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(SETTINGS.headline);
    expect(screen.getByText(SETTINGS.eyebrow)).toBeInTheDocument();
    expect(screen.getByText(SETTINGS.intro)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Become a Member" })).toHaveAttribute("href", "/join");
    expect(screen.getByRole("link", { name: "See Upcoming Shows" })).toHaveAttribute(
      "href",
      "/events",
    );
    expect(screen.getByRole("link", { name: "Donate" })).toHaveAttribute("href", "/donate");
    // The photo is decoration behind the headline.
    const photo = screen.getAllByTestId("sanity-image")[0];
    expect(photo).toHaveAttribute("alt", "");
    expect(photo.closest("[aria-hidden='true']")).not.toBeNull();
    expect(container.querySelector("main")).toBeNull();
  });

  it("puts the soonest event that doesn't repeat in Next up, and the next three others below", async () => {
    render(await HomePage());

    expect(mocks.loadUpcomingEvents).toHaveBeenCalledWith(expect.any(Date), {
      eachEventOnce: true,
    });
    const nextUp = screen.getByRole("region", { name: "Next up" });
    expect(within(nextUp).getByRole("heading", { level: 3 })).toHaveTextContent("The concert");
    expect(within(nextUp).getByRole("link", { name: "Details: The concert" })).toHaveAttribute(
      "href",
      "/events/concert",
    );
    // For screen readers: the date's color and mark say it to the eye.
    expect(within(nextUp).getByText("Posted by the Blues Society")).toBeInTheDocument();

    const upcoming = screen.getByRole("region", { name: "Upcoming events" });
    expect(titles(upcoming)).toEqual(["The weekly-jam", "The members-social", "The workshop"]);
    expect(within(upcoming).getByRole("link", { name: /Full calendar/ })).toHaveAttribute(
      "href",
      "/events",
    );
    // A members-only event shows without its venue to a viewer who may not see it.
    const social = within(upcoming).getAllByRole("article")[1];
    expect(within(social).getByText("Members only")).toBeInTheDocument();
    expect(within(social).getByText(/Location visible to members/)).toBeInTheDocument();
    expect(within(social).queryByText(/Old Mill/)).not.toBeInTheDocument();
  });

  it("marks a members-only event in Next up, without its venue for a visitor", async () => {
    mocks.loadUpcomingEvents.mockResolvedValue([JAM, SOCIAL, WORKSHOP]);
    render(await HomePage());

    const nextUp = screen.getByRole("region", { name: "Next up" });
    expect(within(nextUp).getByRole("heading", { level: 3 })).toHaveTextContent(
      "The members-social",
    );
    expect(within(nextUp).getByText("Members only")).toBeInTheDocument();
    expect(within(nextUp).getByText(/^Location visible to members · /)).toBeInTheDocument();
  });

  it("shows the About page's first text and first photo, with a button to the rest", async () => {
    render(await HomePage());

    // The page's own read, through its members-only rules.
    expect(mocks.getGatedItem).toHaveBeenCalledWith("page", "about", PAGE_CONTENT);
    const about = screen.getByRole("region", { name: "About the Society" });
    expect(within(about).getByText("We keep the blues alive.")).toBeInTheDocument();
    // The text's headings go under the section's own.
    expect(titles(about)).toEqual(["Our mission"]);
    expect(within(about).getByRole("heading", { level: 4 })).toHaveTextContent("In the schools");
    // The photo has its caption, which is where a photographer's credit goes.
    expect(within(about).getByRole("img", { name: "The festival crowd" })).toBeInTheDocument();
    expect(within(about).getByText("Photo: a volunteer")).toBeInTheDocument();
    expect(within(about).getByRole("link", { name: "More about us" })).toHaveAttribute(
      "href",
      "/about",
    );
    // The rest is on the page itself, and the footer has the sentence.
    expect(screen.queryByText("It started with one jam.")).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "The first jam" })).not.toBeInTheDocument();
    expect(screen.queryByText("A community nonprofit.")).not.toBeInTheDocument();
  });

  it("shows the sentence about the Society instead while no page is chosen", async () => {
    mocks.loadHomePageSettings.mockResolvedValue({ ...SETTINGS, aboutSlug: undefined });
    render(await HomePage());

    expect(mocks.getGatedItem).not.toHaveBeenCalled();
    const about = screen.getByRole("region", { name: "About the Society" });
    expect(within(about).getByText("A community nonprofit.")).toBeInTheDocument();
    expect(within(about).queryByRole("link")).not.toBeInTheDocument();
    expect(within(about).queryByRole("img")).not.toBeInTheDocument();
  });

  it.each([
    ["is gone or not published", null],
    // What getGatedItem returns to a viewer who may not see the page.
    [
      "is for members only",
      {
        ...ABOUT,
        visibility: { audience: "members", levels: [] },
        access: { allowed: false, reason: "sign-in" },
        content: null,
      },
    ],
  ])("shows the sentence, and no link, when the page %s", async (_, page) => {
    mocks.getGatedItem.mockResolvedValue(page);
    render(await HomePage());

    const about = screen.getByRole("region", { name: "About the Society" });
    expect(within(about).getByText("A community nonprofit.")).toBeInTheDocument();
    expect(within(about).queryByRole("link")).not.toBeInTheDocument();
  });

  it("has no About section, and no gap for one, with nothing to show in it", async () => {
    vi.stubEnv("BLOG_SHOWN", "");
    vi.stubEnv("MAILERLITE_API_KEY", "");
    mocks.loadHomePageSettings.mockResolvedValue({
      ...SETTINGS,
      aboutSlug: undefined,
      aboutSentence: undefined,
    });
    render(await HomePage());

    expect(screen.queryByRole("region", { name: "About the Society" })).not.toBeInTheDocument();
    // Its box is empty, and CSS hides an empty one.
    const between = screen.getByRole("region", { name: "Our sponsors" }).previousElementSibling;
    expect(between).toBeEmptyDOMElement();
    expect(between).toHaveClass("empty:hidden");
  });

  it("shows the three latest posts that are out, a members-only one without its summary", async () => {
    render(await HomePage());

    expect(mocks.listGatedItems).toHaveBeenCalledWith("post", POST_LIST_CONTENT, {
      order: POST_LIST_ORDER,
    });
    const posts = screen.getByRole("region", { name: "News, recaps & band spotlights" });
    expect(titles(posts)).toEqual(["The recap", "The members-notes", "The education"]);
    expect(within(posts).getByText("The summary of recap.")).toBeInTheDocument();
    const locked = within(posts).getAllByRole("article")[1];
    expect(within(locked).getByText("Members only")).toBeInTheDocument();
    expect(within(locked).queryByText(/summary/)).not.toBeInTheDocument();
    expect(within(posts).getByRole("link", { name: /All posts/ })).toHaveAttribute("href", "/blog");
    // Below About, above the signup box and the sponsors (decision 0041).
    expect(sectionNames()).toEqual([
      "Next up",
      "Upcoming events",
      "About the Society",
      "News, recaps & band spotlights",
      "Get our newsletter",
      "Our sponsors",
      "Membership starts at $30 a year.",
    ]);
  });

  it("shows a scheduled post among the latest in a preview", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: true });
    render(await HomePage());

    const posts = screen.getByRole("region", { name: "News, recaps & band spotlights" });
    expect(titles(posts)).toEqual(["The scheduled", "The recap", "The members-notes"]);
  });

  it("has nothing of the blog while it's hidden, and doesn't read its posts", async () => {
    vi.stubEnv("BLOG_SHOWN", "");
    const { container } = render(await HomePage());

    expect(screen.queryByText("From the blog")).not.toBeInTheDocument();
    expect(container.querySelector('a[href^="/blog"]')).toBeNull();
    expect(mocks.listGatedItems).not.toHaveBeenCalled();
    // About is in its place, between the events and the sponsors (decision 0041).
    expect(sectionNames()).toEqual([
      "Next up",
      "Upcoming events",
      "About the Society",
      "Get our newsletter",
      "Our sponsors",
      "Membership starts at $30 a year.",
    ]);
    // The signup box is in the group that spaces its sections, with About.
    expect(
      screen.getByRole("region", { name: "About the Society" }).parentElement,
    ).toContainElement(screen.getByRole("region", { name: "Get our newsletter" }));
  });

  it("has no newsletter signup box, and no gap for one, until MailerLite is connected", async () => {
    vi.stubEnv("BLOG_SHOWN", "");
    vi.stubEnv("MAILERLITE_API_KEY", "");
    render(await HomePage());

    expect(screen.queryByRole("region", { name: "Get our newsletter" })).not.toBeInTheDocument();
    // Its box is empty, and CSS hides an empty one: About's band comes right before the sponsors.
    const about = screen.getByRole("region", { name: "About the Society" });
    const between = screen.getByRole("region", { name: "Our sponsors" }).previousElementSibling!;
    expect(between).toBeEmptyDOMElement();
    expect(between).toHaveClass("empty:hidden");
    expect(between.previousElementSibling).toBe(about);
  });

  it("ends with the sponsors and the membership band, from the lowest price", async () => {
    render(await HomePage());

    expect(screen.getByRole("region", { name: "Our sponsors" })).toBeInTheDocument();
    const band = screen.getByRole("region", { name: "Membership starts at $30 a year." });
    expect(within(band).getByText(SETTINGS.membershipText)).toBeInTheDocument();
    expect(within(band).getByRole("link", { name: "See membership benefits" })).toHaveAttribute(
      "href",
      "/join",
    );
  });

  it("says when nothing is on the calendar or the blog yet", async () => {
    mocks.loadUpcomingEvents.mockResolvedValue([]);
    mocks.listGatedItems.mockResolvedValue([]);
    render(await HomePage());

    expect(screen.queryByRole("region", { name: "Next up" })).not.toBeInTheDocument();
    expect(screen.getByText("Nothing on the calendar yet. Check back soon.")).toBeInTheDocument();
    expect(screen.getByText("No posts yet. Check back soon.")).toBeInTheDocument();
    expect(screen.queryAllByRole("list")).toHaveLength(0);
  });

  it("says nothing else is coming when Next up holds the only event", async () => {
    mocks.loadUpcomingEvents.mockResolvedValue([CONCERT]);
    render(await HomePage());

    expect(screen.getByRole("region", { name: "Next up" })).toBeInTheDocument();
    expect(
      screen.getByText("Nothing else on the calendar yet. Check back soon."),
    ).toBeInTheDocument();
  });

  it("still shows the page when the events, the About page or the posts can't be loaded", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.loadUpcomingEvents.mockRejectedValue(new Error("Sanity is down"));
    mocks.getGatedItem.mockRejectedValue(new Error("Sanity is down"));
    mocks.listGatedItems.mockRejectedValue(new Error("Sanity is down"));
    render(await HomePage());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(SETTINGS.headline);
    expect(screen.queryByRole("region", { name: "Next up" })).not.toBeInTheDocument();
    expect(screen.getByText(/The calendar can't be shown right now/)).toBeInTheDocument();
    expect(screen.getByText(/The latest posts can't be shown right now/)).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "About the Society" })).getByText(
        "A community nonprofit.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Our sponsors" })).toBeInTheDocument();
    expect(error).toHaveBeenCalledTimes(3);
    error.mockRestore();
  });

  it("shows no photo until there is one", async () => {
    mocks.loadHomePageSettings.mockResolvedValue({ ...SETTINGS, photo: undefined });
    mocks.getGatedItem.mockResolvedValue({
      ...ABOUT,
      content: { blocks: ABOUT.content.blocks.filter(({ _type }) => _type === "textBlock") },
    });
    render(await HomePage());

    expect(screen.getByRole("region", { name: "About the Society" })).toBeInTheDocument();
    expect(screen.queryByTestId("sanity-image")).not.toBeInTheDocument();
  });
});
