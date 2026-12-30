import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST_LIST_CONTENT, POST_LIST_ORDER, type PostListItem } from "@/lib/blog/posts";
import type { EventOccurrence } from "@/lib/events/load";
import type { HomePageSettings } from "@/sanity/content/home-page";
import { HomePage } from "./home-page";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  draftMode: vi.fn(async () => ({ isEnabled: false })),
  loadUpcomingEvents: vi.fn(),
  listGatedItems: vi.fn(),
  loadHomePageSettings: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
vi.mock("next/headers", () => ({ draftMode: mocks.draftMode }));
// The loaders, tested in lib/events/load.test.ts, sanity/content and sanity/content/home-page.test.ts.
vi.mock("@/lib/events/load", () => ({ loadUpcomingEvents: mocks.loadUpcomingEvents }));
vi.mock("@/sanity/content", () => ({ listGatedItems: mocks.listGatedItems }));
vi.mock("@/sanity/content/home-page", () => ({
  loadHomePageSettings: mocks.loadHomePageSettings,
}));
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
  membershipText: "Discounts and members-only socials.",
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
  mocks.loadHomePageSettings.mockResolvedValue(SETTINGS);
  mocks.loadUpcomingEvents.mockResolvedValue([JAM, CONCERT, SOCIAL, WORKSHOP, LATER]);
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

describe("HomePage", () => {
  it("shows the Studio's words and photo at the top, with both calls to action", async () => {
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
    // The photo is decoration behind the headline.
    const photo = screen.getByTestId("sanity-image");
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
    // The sections around it are still there.
    for (const name of ["Upcoming events", "Our sponsors", "Membership starts at $30 a year."]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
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

  it("still shows the page when the events or the posts can't be loaded", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.loadUpcomingEvents.mockRejectedValue(new Error("Sanity is down"));
    mocks.listGatedItems.mockRejectedValue(new Error("Sanity is down"));
    render(await HomePage());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(SETTINGS.headline);
    expect(screen.queryByRole("region", { name: "Next up" })).not.toBeInTheDocument();
    expect(screen.getByText(/The calendar can't be shown right now/)).toBeInTheDocument();
    expect(screen.getByText(/The latest posts can't be shown right now/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Our sponsors" })).toBeInTheDocument();
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it("shows no photo until there is one", async () => {
    mocks.loadHomePageSettings.mockResolvedValue({ ...SETTINGS, photo: undefined });
    render(await HomePage());

    expect(screen.queryByTestId("sanity-image")).not.toBeInTheDocument();
  });
});
