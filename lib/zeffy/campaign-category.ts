// Which Zeffy campaign category is the membership form's. Zeffy keeps the form as a ticketing
// campaign, like a ticket sale, so its category is what tells them apart. A campaign's category is
// a free string, and Zeffy gives the Society's real membership form "MembershipV2"; a payment's
// campaign_category is "membership" (the spec snapshot's list). So any category that starts with
// "membership", whatever its case, is the form's (decision 0026). Every category check goes through
// isMembershipCategory: the form is never offered as a ticket sale (lib/zeffy/ticket-sales.ts, for
// the Studio's picker and Import from Zeffy) or shown as one (lib/zeffy/my-tickets.ts), and a
// payment on it counts as a membership (lib/zeffy/membership.ts). No server code.

/**
 * Whether a campaign category (a campaign's category, or a payment's campaign_category) is the
 * membership form's: one that starts with "membership", whatever its case, such as "MembershipV2".
 */
export function isMembershipCategory(category: string): boolean {
  return category.toLowerCase().startsWith("membership");
}
