// Who posted an event on the calendar: the Society or a member (decision 0041). The Events page and
// the home page mark every event with it (components/ui/posted-by-mark.tsx), and their key says what
// the marks mean.

export type PostedBy = "society" | "member";

/** What follows "posted by" for each, in the key's order. */
export const POSTED_BY: Record<PostedBy, string> = {
  society: "the Blues Society",
  member: "a member",
};
