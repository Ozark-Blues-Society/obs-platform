import { describe, expect, it } from "vitest";
import { gigStatusLabel, gigsToList, myGigs, waitingCount, type MyGig } from "./my-gigs-state";

// 8 PM Central on December 4, 2026.
const DEC_4 = "2026-12-05T02:00:00.000Z";

/** An event row as MEMBER_GIGS_QUERY gives it. */
const row = (id: string, changes: Record<string, unknown> = {}) => ({
  _id: id,
  title: `Gig ${id}`,
  start: DEC_4,
  submissionStatus: "pending",
  slug: `gig-${id.replace(/\W/g, "-")}`,
  ...changes,
});

describe("myGigs", () => {
  it("has a gig wait for an editor while it's a draft", () => {
    expect(myGigs([row("drafts.a1")])).toEqual([
      {
        id: "a1",
        title: "Gig drafts.a1",
        start: DEC_4,
        status: "pending",
        path: null,
        directorOf: null,
      },
    ]);
  });

  it("says which venue's director sent an event, waiting or published", () => {
    const gigs = myGigs([
      row("drafts.a1", { directorOf: "venue-riverside" }),
      row("b2", { directorOf: "venue-riverside" }),
      row("drafts.c3", { directorOf: null }),
      row("drafts.d4", { directorOf: 7 }),
    ]);
    expect(gigs.map(({ id, status, directorOf }) => [id, status, directorOf])).toEqual([
      ["a1", "pending", "venue-riverside"],
      ["b2", "published", "venue-riverside"],
      ["c3", "pending", null],
      ["d4", "pending", null],
    ]);
  });

  it("has it declined once an editor declines the draft", () => {
    expect(myGigs([row("drafts.a1", { submissionStatus: "declined" })])).toMatchObject([
      { id: "a1", status: "declined", path: null },
    ]);
  });

  it("has it published once there's a published copy, whose status still says pending", () => {
    // The Studio's Publish copies the draft as it is, "pending" included, and removes the draft.
    expect(myGigs([row("a1", { slug: "the-band-2026-12-04" })])).toEqual([
      {
        id: "a1",
        title: "Gig a1",
        start: DEC_4,
        status: "published",
        path: "/events/the-band-2026-12-04",
        directorOf: null,
      },
    ]);
  });

  it("makes one gig of a published copy and an editor's newer draft, as the published copy says", () => {
    const gigs = myGigs([
      row("drafts.a1", { title: "Edited, not yet published", start: "2026-12-12T02:00:00.000Z" }),
      row("a1", { title: "On the calendar", slug: "on-the-calendar" }),
    ]);
    expect(gigs).toEqual([
      {
        id: "a1",
        title: "On the calendar",
        start: DEC_4,
        status: "published",
        path: "/events/on-the-calendar",
        directorOf: null,
      },
    ]);
  });

  it("has a gig an editor unpublished declined: back to a draft no editor is asked to look at", () => {
    // The Studio's Unpublish copies the published gig, "published" included, back to a draft and
    // deletes the published copy. The editors' Member submissions list shows "pending" only, and
    // Decline applies to pending gigs only, so the gig mustn't keep one of the member's places.
    const gigs = myGigs([row("drafts.a1", { submissionStatus: "published" })]);
    expect(gigs).toMatchObject([{ id: "a1", status: "declined", path: null }]);
    expect(waitingCount(gigs, null)).toBe(0);
    // Like any gig an editor has dealt with, it drops off the list after its date.
    expect(gigsToList(gigs, new Date("2026-12-06T12:00:00Z"))).toEqual([]);
  });

  it("keeps a gig published while an editor edits it, though the draft says published too", () => {
    // N-2's Publish marks the gig "published", and an editor's newer draft copies it as it is.
    const gigs = myGigs([
      row("drafts.a1", { submissionStatus: "published", title: "Edited, not yet published" }),
      row("a1", { submissionStatus: "published", slug: "on-the-calendar" }),
    ]);
    expect(gigs).toMatchObject([
      { id: "a1", title: "Gig a1", status: "published", path: "/events/on-the-calendar" },
    ]);
  });

  it("goes by the documents, not a status the draft can't have yet", () => {
    expect(myGigs([row("drafts.a1", { submissionStatus: undefined })])).toMatchObject([
      { status: "pending" },
    ]);
  });

  it("leaves out what isn't a draft or a published copy, and rows without an ID", () => {
    expect(
      myGigs([
        row("versions.r1.a1"),
        row("drafts.a.b"),
        row("drafts."),
        { title: "No ID" },
        null,
        "nonsense",
      ]),
    ).toEqual([]);
    expect(myGigs(null)).toEqual([]);
    expect(myGigs({ _id: "a1" })).toEqual([]);
  });

  it("copes with a draft an editor half cleared", () => {
    expect(myGigs([row("drafts.a1", { title: "  ", start: "soon", slug: null })])).toEqual([
      {
        id: "a1",
        title: "Untitled gig",
        start: null,
        status: "pending",
        path: null,
        directorOf: null,
      },
    ]);
    // A published copy without a web address has no page to link to.
    expect(myGigs([row("a1", { slug: undefined })])).toMatchObject([
      { status: "published", path: null },
    ]);
  });
});

describe("waitingCount", () => {
  const gig = (
    id: string,
    status: MyGig["status"],
    { start = DEC_4, directorOf = null }: Partial<Pick<MyGig, "start" | "directorOf">> = {},
  ): MyGig => ({ id, title: id, start, status, path: null, directorOf });

  it("counts the gigs waiting for an editor, whatever their date", () => {
    expect(
      waitingCount(
        [
          gig("a", "pending"),
          gig("b", "pending", { start: "2020-01-01T02:00:00.000Z" }),
          gig("c", "pending", { start: null }),
          gig("d", "published"),
          gig("e", "declined"),
        ],
        null,
      ),
    ).toBe(3);
    expect(waitingCount([], null)).toBe(0);
  });

  it("counts a director's events for each of their venues, apart from their own gigs", () => {
    const gigs = [
      gig("own", "pending"),
      gig("tap-1", "pending", { directorOf: "venue-riverside" }),
      gig("tap-2", "pending", { directorOf: "venue-riverside" }),
      gig("tap-3", "published", { directorOf: "venue-riverside" }),
      gig("tap-4", "declined", { directorOf: "venue-riverside" }),
      gig("attic-1", "pending", { directorOf: "venue-attic" }),
    ];
    expect(waitingCount(gigs, null)).toBe(1);
    expect(waitingCount(gigs, "venue-riverside")).toBe(2);
    expect(waitingCount(gigs, "venue-attic")).toBe(1);
    expect(waitingCount(gigs, "venue-mill")).toBe(0);
  });
});

describe("gigsToList", () => {
  const gig = (id: string, start: string | null, status: MyGig["status"] = "published"): MyGig => ({
    id,
    title: id,
    start,
    status,
    path: null,
    directorOf: null,
  });
  // 1 AM on December 2 in UTC: still the evening of December 1 in Central Time.
  const NOW = new Date("2026-12-02T01:00:00Z");

  it("keeps gigs from today on, in Central Time, and any still waiting", () => {
    const listed = gigsToList(
      [
        gig("late-last-night", "2026-12-01T05:30:00.000Z"), // 11:30 PM Central, November 30
        gig("this-morning", "2026-12-01T15:00:00.000Z"),
        gig("next-week", "2026-12-09T02:00:00.000Z"),
        gig("waiting-but-over", "2026-11-20T02:00:00.000Z", "pending"),
        gig("declined-and-over", "2026-11-20T02:00:00.000Z", "declined"),
        gig("declined-soon", "2026-12-03T02:00:00.000Z", "declined"),
      ],
      NOW,
    );
    expect(listed.map((each) => each.id)).toEqual([
      "waiting-but-over",
      "this-morning",
      "declined-soon",
      "next-week",
    ]);
  });

  it("puts gigs without a start time last, in a steady order", () => {
    const listed = gigsToList(
      [gig("z", null), gig("b", null), gig("a", "2026-12-09T02:00:00.000Z")],
      NOW,
    );
    expect(listed.map((each) => each.id)).toEqual(["a", "b", "z"]);
  });
});

describe("gigStatusLabel", () => {
  it("names each status as the Studio does", () => {
    expect(["pending", "published", "declined"].map((s) => gigStatusLabel(s as never))).toEqual([
      "Waiting for an editor",
      "Published",
      "Declined",
    ]);
  });
});
