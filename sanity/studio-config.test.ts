// @vitest-environment node
import { evaluate, parse } from "groq-js";
import type { Workspace } from "sanity";
// createStructureBuilder is internal to Sanity; it's how the Structure tool builds the navigation.
import {
  createStructureBuilder,
  type DocumentList,
  type ListBuilder,
  type ListItem,
} from "sanity/structure";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resolve } from "./presentation";
import { documentTypes } from "./schemas";
import { BOARD_BENEFITS } from "./schemas/board-benefits";
import { MEMBER_SUBMISSIONS_FILTER, structure } from "./structure";
import { createTestWorkspace } from "./test-workspace";

let workspace: Workspace;

beforeAll(async () => {
  workspace = await createTestWorkspace(() => []);
});

function navigation(): ListItem[] {
  const S = createStructureBuilder({
    source: workspace.unstable_sources[0],
    perspectiveStack: [],
  });
  return (structure(S, {} as never) as ListBuilder)
    .serialize({ path: [] })
    .items.filter((item): item is ListItem => item.type === "listItem");
}

describe("the Content Studio", () => {
  it("lists the content in the concept's order, with Site settings last", () => {
    const S = createStructureBuilder({
      source: workspace.unstable_sources[0],
      perspectiveStack: [],
    });
    const items = (structure(S, {} as never) as ListBuilder).serialize({ path: [] }).items;
    expect(items.map((item) => (item.type === "divider" ? "—" : item.title))).toEqual([
      "Pages",
      "Events",
      "Member submissions",
      "Blog posts",
      "Sponsors",
      "Sponsor tiers",
      "Venues",
      "Directory entries",
      "People",
      "—",
      "Site settings",
    ]);
    expect(
      items
        .map((item) => item.id)
        .filter((id) => !id.startsWith("__") && id !== "memberSubmissions"),
    ).toEqual(documentTypes.map((type) => type.name));
  });

  it("has the Import from Zeffy tool, after the Studio's own tools", () => {
    const tools = workspace.tools.map((tool) => [tool.name, tool.title]);
    expect(tools.slice(0, 2)).toEqual([
      ["structure", "Structure"],
      ["presentation", "Presentation"],
    ]);
    expect(tools.at(-1)).toEqual(["zeffy-import", "Import from Zeffy"]);
    expect(tools.filter(([name]) => name === "zeffy-import")).toHaveLength(1);
  });

  it("keeps exactly one Site settings: nobody can create, duplicate, delete or unpublish it", () => {
    const creatable = workspace.document
      .resolveNewDocumentOptions({ type: "global" })
      .map((option) => option.templateId);
    expect(creatable).not.toContain("siteSettings");
    expect(creatable).toContain("page");

    const actionsFor = (schemaType: string, singleton?: string) =>
      workspace.document
        .actions({
          schemaType,
          documentId: schemaType,
          ...(singleton ? { singleton } : {}),
        } as never)
        .map((action) => action.action);
    const settingsActions = actionsFor("siteSettings", "siteSettings");
    expect(settingsActions).toContain("publish");
    for (const hidden of ["delete", "duplicate", "unpublish"]) {
      expect(settingsActions).not.toContain(hidden);
      expect(actionsFor("page")).toContain(hidden);
    }
  });

  it("doesn't let a content release unpublish Site settings", () => {
    // A document's copy in a release gets the release's actions instead. Sanity works out from the
    // document ID that "siteSettings" is the singleton, so the context doesn't name it.
    const actionsInRelease = (schemaType: string) =>
      workspace.document
        .actions({
          schemaType,
          documentId: schemaType,
          versionType: "version",
          releaseId: "rSpringUpdate",
        })
        .map((action) => action.action);
    const settingsActions = actionsInRelease("siteSettings");
    // Taking Site settings out of the release is fine: the published copy stays.
    expect(settingsActions).toContain("discardVersion");
    expect(settingsActions).not.toContain("unpublishVersion");
    expect(actionsInRelease("page")).toContain("unpublishVersion");
  });

  it("starts Site settings with the board's benefits table, and the site sending its renewal reminders", () => {
    const template = workspace.templates.find((t) => t.id === "siteSettings");
    expect(template?.value).toEqual({
      membershipBenefits: BOARD_BENEFITS,
      zeffySendsRenewalReminders: false,
    });
  });
});

describe("the Presentation tool", () => {
  type Resolver = { resolve: (doc: { title?: string; slug?: string } | null) => unknown };
  const locations = resolve.locations as Record<string, Resolver>;

  afterEach(() => vi.unstubAllEnvs());

  it("knows where a post appears while the blog is shown, and says so while it's hidden", async () => {
    expect(locations.post).toEqual({
      message: "The blog is hidden for now, so posts aren't on the website.",
      tone: "caution",
    });
    vi.stubEnv("BLOG_SHOWN", "true");
    vi.resetModules();
    const shown = (await import("./presentation")).resolve.locations as Record<string, Resolver>;
    expect(shown.post.resolve({ title: "Fall Fest Recap", slug: "fall-fest-recap" })).toEqual({
      locations: [
        { title: "Fall Fest Recap", href: "/blog/fall-fest-recap" },
        { title: "Blog", href: "/blog" },
      ],
    });
  });

  it("knows where pages, events and venues appear on the site", () => {
    expect(
      locations.page.resolve({ title: "About & Volunteer", slug: "about-and-volunteer" }),
    ).toEqual({
      locations: [{ title: "About & Volunteer", href: "/about-and-volunteer" }],
    });
    expect(locations.event.resolve({ slug: "weekly-open-jam" })).toEqual({
      locations: [
        { title: "Untitled event", href: "/events/weekly-open-jam" },
        { title: "Events calendar", href: "/events" },
      ],
    });
    // A venue is named by its name; its page is /venues/<web address> (backlog V-3).
    expect(locations.venue.resolve({ title: "Old Mill Music Hall", slug: "old-mill" })).toEqual({
      locations: [{ title: "Old Mill Music Hall", href: "/venues/old-mill" }],
    });
    expect(locations.venue.resolve({ title: "The Bluebird Lounge" })).toEqual({ locations: [] });
    expect((resolve.locations as Record<string, { select?: unknown }>).venue.select).toEqual({
      title: "name",
      slug: "slug.current",
    });
    expect(locations.page.resolve(null)).toEqual({ locations: [] });
    // The home page's words and photo, and the Donate page's words and form.
    expect((resolve.locations as Record<string, unknown>).siteSettings).toEqual({
      locations: [
        { title: "Home page", href: "/" },
        { title: "Donate page", href: "/donate" },
      ],
    });
  });

  it("finds the document behind the home page, the Donate page and a page, post, event or venue address", () => {
    expect(resolve.mainDocuments).toEqual([
      { route: "/", filter: '_id == "siteSettings"' },
      // Before /:slug, which would look for a page: no page can have the address donate.
      { route: "/donate", filter: '_id == "siteSettings"' },
      { route: "/blog/:slug", filter: '_type == "post" && slug.current == $slug' },
      { route: "/events/:slug", filter: '_type == "event" && slug.current == $slug' },
      { route: "/venues/:slug", filter: '_type == "venue" && slug.current == $slug' },
      { route: "/:slug", filter: '_type == "page" && slug.current == $slug' },
    ]);
  });
});

/**
 * The documents a Studio list sees: Sanity queries in the drafts perspective, where a draft takes
 * its published copy's place, under the published ID.
 */
function inDraftsPerspective(documents: ({ _id: string } & Record<string, unknown>)[]) {
  const seen = new Map<string, Record<string, unknown>>();
  for (const document of documents) {
    if (document._id.startsWith("drafts.")) continue;
    seen.set(document._id, document);
  }
  for (const document of documents) {
    if (!document._id.startsWith("drafts.")) continue;
    const publishedId = document._id.slice("drafts.".length);
    seen.set(publishedId, { ...document, _id: publishedId, _originalId: document._id });
  }
  return [...seen.values()];
}

describe("Member submissions", () => {
  const gig = (id: string, submissionStatus: string) => ({
    _id: id,
    _type: "event",
    title: id,
    submittedBy: { profileId: "00000000-0000-4000-8100-000000000019", name: "Sam Rivers" },
    submissionStatus,
  });

  it("sits under Events, listing the gigs members sent that wait, the soonest first", () => {
    const item = navigation().find((each) => each.id === "memberSubmissions");
    expect(item?.title).toBe("Member submissions");
    expect(item?.schemaType?.name).toBe("event");
    const list = item?.child as DocumentList;
    expect(list).toMatchObject({
      id: "memberSubmissions",
      title: "Member submissions",
      type: "documentList",
      schemaTypeName: "event",
      options: {
        filter: MEMBER_SUBMISSIONS_FILTER,
        defaultOrdering: [{ field: "start", direction: "asc" }],
      },
    });
    // Nobody creates an event from it: an editor's own events belong under Events.
    expect(list.initialValueTemplates).toEqual([]);
  });

  it("shows each gig still waiting, and none an editor published or declined", async () => {
    const dataset = inDraftsPerspective([
      gig("drafts.gig-waiting", "pending"),
      gig("drafts.gig-declined", "declined"),
      gig("gig-published", "published"),
      // A published gig an editor is changing again.
      gig("gig-edited", "published"),
      gig("drafts.gig-edited", "published"),
      // Published some other way (a release, say), so still saying pending: it stays listed.
      gig("gig-released", "pending"),
      { _id: "drafts.editors-own", _type: "event", title: "Open jam" },
      { _id: "editors-published", _type: "event", title: "Fall Fest" },
      { _id: "drafts.post-1", _type: "post", submissionStatus: "pending" },
    ]);
    const listed = await (
      await evaluate(parse(`*[${MEMBER_SUBMISSIONS_FILTER}]._id`), { dataset })
    ).get();
    expect([...listed].sort()).toEqual(["gig-released", "gig-waiting"]);
  });
});

describe("an event's actions", () => {
  const actionsOf = (schemaType: string, versionType?: string) =>
    workspace.document
      .actions({ schemaType, documentId: "gig-1", versionType } as never)
      .map((action) => [action.action, action.displayName]);

  // The Studio asks for a draft's actions with versionType "draft". Then Sanity's own scheduled
  // drafts plugin drops every Schedule and puts its own after Publish; the config's actions run
  // after Sanity's plugins, so they still wrap it.
  const VERSION_TYPES = [undefined, "draft"];

  it("review members' gigs: Publish marks them, Decline comes next, Schedule waits", () => {
    for (const versionType of VERSION_TYPES) {
      const actions = actionsOf("event", versionType);
      expect(actions.slice(0, 2), versionType).toEqual([
        ["publish", "GigPublishAction"],
        ["declineGig", "DeclineGigAction"],
      ]);
      expect(
        actions.filter(([action]) => action === "schedule"),
        versionType,
      ).toEqual([["schedule", "GigScheduleAction"]]);
      expect(actions.filter(([action]) => action === "publish")).toHaveLength(1);
    }
  });

  it("are the Studio's own on every other type", () => {
    for (const versionType of VERSION_TYPES) {
      for (const type of ["page", "post", "venue"]) {
        const actions = actionsOf(type, versionType);
        expect(actions).toContainEqual(["publish", "PublishAction"]);
        expect(actions.map(([action]) => action)).not.toContain("declineGig");
        expect(actions.map(([, name]) => name)).not.toContain("GigScheduleAction");
      }
    }
  });
});
