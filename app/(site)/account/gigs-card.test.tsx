import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GIG_MESSAGES } from "@/lib/gigs/gig-state";
import type { MyGig } from "@/lib/gigs/my-gigs-state";
import type { MembershipStanding } from "@/lib/members/membership";
import { GIGS_CANT_SHOW, GigsCard, postsGigs } from "./gigs-card";

// Noon on December 1, 2026 in Central Time.
const NOW = new Date("2026-12-01T18:00:00Z");

const active = (changes: Partial<Extract<MembershipStanding, { kind: "active" }>> = {}) =>
  ({
    kind: "active",
    level: "band",
    expiresAt: "2027-03-15T00:00:00Z",
    autoRenew: false,
    endsSoon: false,
    ...changes,
  }) as const;
const LAPSED: MembershipStanding = {
  kind: "lapsed",
  level: "band",
  expiresAt: "2026-11-01T00:00:00Z",
  autoRenew: false,
};
const NONE: MembershipStanding = { kind: "none" };

const gig = (id: string, start: string | null, status: MyGig["status"], path?: string): MyGig => ({
  id,
  title: `Gig ${id}`,
  start,
  status,
  path: path ?? null,
  directorOf: null,
});
/** An event they sent as the Riverside Tap's director (backlog V-4). */
const venueEvent = (...args: Parameters<typeof gig>): MyGig => ({
  ...gig(...args),
  directorOf: "venue-riverside",
});

// 8 PM Central on each day.
const DEC_4 = "2026-12-05T02:00:00.000Z";
const DEC_11 = "2026-12-12T02:00:00.000Z";
const JAN_8 = "2027-01-09T02:00:00.000Z";
/** Earlier today, Central Time. */
const TODAY = "2026-12-01T15:00:00.000Z";
/** Last night, Central Time: already the 1st in UTC. */
const LAST_NIGHT = "2026-12-01T02:00:00.000Z";

const card = () => screen.getByRole("region", { name: "My gigs" });

/** Each gig in the list: its title, and its status tag. */
function listed(): [string, string][] {
  const list = within(card()).queryByRole("list");
  if (!list) return [];
  return within(list)
    .getAllByRole("heading", { level: 3 })
    .map((heading) => {
      const item = heading.closest("li")!;
      const tag = item.querySelector("span.uppercase")!;
      return [heading.textContent ?? "", tag.textContent ?? ""];
    });
}

describe("GigsCard", () => {
  it.each(["band", "business", "sponsor"] as const)(
    "offers an active %s member the gig form, before they've sent any gigs",
    (level) => {
      render(<GigsCard membership={active({ level })} gigs={[]} now={NOW} />);
      expect(within(card()).getByRole("link", { name: "Submit a gig" })).toHaveAttribute(
        "href",
        "/account/gigs/new",
      );
      expect(card()).toHaveTextContent("You haven’t sent any gigs yet.");
      expect(card()).toHaveTextContent("Up to 5 of your gigs can wait for an editor at one time.");
    },
  );

  it("still offers it while a membership is about to end", () => {
    render(<GigsCard membership={active({ endsSoon: true })} gigs={[]} now={NOW} />);
    expect(screen.getByRole("link", { name: "Submit a gig" })).toBeInTheDocument();
  });

  it("lists the member's gigs soonest first, with where each stands", () => {
    render(
      <GigsCard
        membership={active()}
        gigs={[
          gig("c", JAN_8, "declined"),
          gig("a", DEC_4, "pending"),
          gig("b", DEC_11, "published", "/events/gig-b-2026-12-11"),
        ]}
        now={NOW}
      />,
    );
    expect(listed()).toEqual([
      ["Gig a", "Waiting for an editor"],
      ["Gig b", "Published"],
      ["Gig c", "Declined"],
    ]);
    // A published gig links to its page; the others aren't on the site.
    const links = within(card()).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Gig b", "/events/gig-b-2026-12-11"],
      ["Submit a gig", "/account/gigs/new"],
    ]);
    const date = within(card()).getByText("Dec 4, 2026");
    expect(date.tagName).toBe("TIME");
    expect(date).toHaveAttribute("dateTime", DEC_4);
  });

  it("drops gigs that are over, but keeps any still waiting for an editor", () => {
    render(
      <GigsCard
        membership={active()}
        gigs={[
          gig("over-published", LAST_NIGHT, "published", "/events/over"),
          gig("over-declined", LAST_NIGHT, "declined"),
          gig("over-waiting", LAST_NIGHT, "pending"),
          gig("today", TODAY, "published", "/events/today"),
          gig("undated", null, "declined"),
        ]}
        now={NOW}
      />,
    );
    expect(listed()).toEqual([
      ["Gig over-waiting", "Waiting for an editor"],
      ["Gig today", "Published"],
      ["Gig undated", "Declined"],
    ]);
  });

  it("says none are coming up when every gig is over", () => {
    render(<GigsCard membership={active()} gigs={[gig("x", LAST_NIGHT, "published")]} now={NOW} />);
    expect(listed()).toEqual([]);
    expect(card()).toHaveTextContent("None of your gigs are coming up.");
  });

  it("with five gigs waiting for an editor, says so in place of the way in to the form", () => {
    const waiting = ["1", "2", "3", "4", "5"].map((id) => gig(id, DEC_4, "pending"));
    const { rerender } = render(<GigsCard membership={active()} gigs={waiting} now={NOW} />);
    expect(within(card()).queryByRole("link", { name: "Submit a gig" })).toBeNull();
    expect(card()).toHaveTextContent(GIG_MESSAGES.pendingFull);

    // Four waiting and one declined: there's room for another.
    rerender(
      <GigsCard
        membership={active()}
        gigs={[...waiting.slice(0, 4), gig("6", DEC_4, "declined"), gig("7", DEC_4, "published")]}
        now={NOW}
      />,
    );
    expect(within(card()).getByRole("link", { name: "Submit a gig" })).toBeInTheDocument();
    expect(card()).not.toHaveTextContent(GIG_MESSAGES.pendingFull);
  });

  it("counts gigs that are over but still waiting toward the five", () => {
    const waiting = ["1", "2", "3", "4", "5"].map((id) => gig(id, LAST_NIGHT, "pending"));
    render(<GigsCard membership={active()} gigs={waiting} now={NOW} />);
    expect(listed()).toHaveLength(5);
    expect(within(card()).queryByRole("link", { name: "Submit a gig" })).toBeNull();
  });

  it("lists the events a venue's director sent among their gigs, with where each stands", () => {
    render(
      <GigsCard
        membership={active({ level: "business" })}
        gigs={[
          venueEvent("c", JAN_8, "declined"),
          venueEvent("a", DEC_4, "pending"),
          gig("b", DEC_11, "pending"),
          venueEvent("d", JAN_8, "published", "/events/gig-d"),
        ]}
        now={NOW}
      />,
    );
    expect(listed()).toEqual([
      ["Gig a", "Waiting for an editor"],
      ["Gig b", "Waiting for an editor"],
      ["Gig c", "Declined"],
      ["Gig d", "Published"],
    ]);
    expect(card()).toHaveTextContent(
      "Up to 5 of your gigs can wait for an editor at one time, and up to 20 events you add at a venue you direct, counted separately. Once an editor",
    );
  });

  it("leaves a director's own gigs their places, however many of their events wait", () => {
    const events = Array.from({ length: 20 }, (_, n) => venueEvent(`${n}`, DEC_4, "pending"));
    render(
      <GigsCard
        membership={active({ level: "business" })}
        gigs={[...events, gig("own", DEC_4, "pending")]}
        now={NOW}
      />,
    );
    expect(listed()).toHaveLength(21);
    expect(within(card()).getByRole("link", { name: "Submit a gig" })).toBeInTheDocument();
    expect(card()).not.toHaveTextContent(GIG_MESSAGES.pendingFull);
  });

  it("says when the gigs can't be shown, and still offers the form", () => {
    render(<GigsCard membership={active()} gigs={null} now={NOW} />);
    expect(within(card()).getByRole("alert")).toHaveTextContent(GIGS_CANT_SHOW);
    expect(within(card()).getByRole("link", { name: "Submit a gig" })).toBeInTheDocument();
  });

  it.each([
    ["an active Individual member", active({ level: "individual" })],
    ["a Band member whose membership ended", LAPSED],
    ["someone who isn't a member", NONE],
  ])("shows %s nothing, when they have no gigs to show", (_who, membership) => {
    for (const gigs of [[], null, [gig("x", LAST_NIGHT, "published")]]) {
      const { container, unmount } = render(
        <GigsCard membership={membership} gigs={gigs} now={NOW} />,
      );
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it.each([
    ["a Band member whose membership ended", LAPSED],
    ["a member now at the Individual level", active({ level: "individual" })],
  ])("shows %s the gigs they sent, without the form", (_who, membership) => {
    render(<GigsCard membership={membership} gigs={[gig("a", DEC_4, "pending")]} now={NOW} />);
    expect(listed()).toEqual([["Gig a", "Waiting for an editor"]]);
    expect(within(card()).queryByRole("link", { name: "Submit a gig" })).toBeNull();
    expect(card()).toHaveTextContent(
      "Posting gigs is a benefit of Band, Business and Sponsor memberships while they’re current.",
    );
    expect(card()).not.toHaveTextContent("Playing a show?");
  });
});

describe("postsGigs", () => {
  it("is true for an active Band, Business or Sponsor membership only", () => {
    expect(
      (["band", "business", "sponsor", "individual"] as const).map((level) =>
        postsGigs(active({ level })),
      ),
    ).toEqual([true, true, true, false]);
    expect(postsGigs(active({ endsSoon: true }))).toBe(true);
    expect(postsGigs(LAPSED)).toBe(false);
    expect(postsGigs(NONE)).toBe(false);
  });
});
