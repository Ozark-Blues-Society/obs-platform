// The Content Studio's navigation, in the order of the approved concept (docs/design/screenshots,
// 12–15): content types first, then Site settings. Member submissions, the gigs waiting for an
// editor (backlog N-2), sits under Events, which it's part of.
import type { StructureBuilder, StructureResolver } from "sanity/structure";
import { apiVersion } from "./env";
import { MEMBER_SUBMISSIONS_LIST } from "./paths";

/**
 * The gigs members sent that wait for an editor: events whose submissionStatus is still pending.
 * The Studio lists documents as the editor sees them, with each draft in place of its published
 * copy, so a gig an editor publishes or declines leaves the list (sanity/gig-review.tsx). A gig
 * published some other way, in a release say, still says pending, so it stays on the list too.
 */
export const MEMBER_SUBMISSIONS_FILTER = `_type == "event" && submissionStatus == "pending"`;

function typeList(S: StructureBuilder, type: string, title: string, orderBy?: string) {
  const list = S.documentTypeList(type).title(title);
  return S.documentTypeListItem(type)
    .title(title)
    .child(orderBy ? list.defaultOrdering([{ field: orderBy, direction: "desc" }]) : list);
}

function memberSubmissions(S: StructureBuilder) {
  return S.listItem()
    .id(MEMBER_SUBMISSIONS_LIST)
    .title("Member submissions")
    .schemaType("event")
    .child(
      S.documentList()
        .id(MEMBER_SUBMISSIONS_LIST)
        .title("Member submissions")
        .schemaType("event")
        .apiVersion(apiVersion)
        .filter(MEMBER_SUBMISSIONS_FILTER)
        // The soonest gig first: it's the one that can't wait.
        .defaultOrdering([{ field: "start", direction: "asc" }])
        // Members send these. An event an editor creates belongs under Events.
        .initialValueTemplates([]),
    );
}

export const structure: StructureResolver = (S) =>
  S.list()
    .title("Content")
    .items([
      typeList(S, "page", "Pages"),
      typeList(S, "event", "Events", "start"),
      memberSubmissions(S),
      typeList(S, "post", "Blog posts", "publishedAt"),
      typeList(S, "sponsor", "Sponsors"),
      typeList(S, "sponsorTier", "Sponsor tiers"),
      typeList(S, "venue", "Venues"),
      typeList(S, "directoryEntry", "Directory entries"),
      typeList(S, "person", "People"),
      S.divider(),
      S.listItem().singleton("siteSettings"),
    ]);
