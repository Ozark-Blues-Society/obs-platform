// Where each kind of Sanity document lives on the site. The slug fields' descriptions, the
// Presentation tool (sanity/presentation.ts) and the site's routes (C-2, P-2, P-3, V-3) use these.

export const pagePath = (slug: string) => `/${slug}`;
export const postPath = (slug: string) => `/blog/${slug}`;
export const eventPath = (slug: string) => `/events/${slug}`;
export const venuePath = (slug: string) => `/venues/${slug}`;

export const BLOG_PATH = "/blog";
export const EVENTS_PATH = "/events";

/**
 * The Content Studio's "Member submissions" list (sanity/structure.ts): the gigs members sent that
 * wait for an editor (backlog N-2). The Structure tool names it this in its addresses.
 */
export const MEMBER_SUBMISSIONS_LIST = "memberSubmissions";

/**
 * A member's gig, open in the Studio's Member submissions list, from the Studio's own address
 * (`/studio`): where the email to editors links. `eventId` is the event's ID without "drafts.".
 */
export const memberSubmissionPath = (studioPath: string, eventId: string) =>
  `${studioPath}/structure/${MEMBER_SUBMISSIONS_LIST};${eventId}`;
