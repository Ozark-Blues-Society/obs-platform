// Staff roles (user_roles in docs/spec/architecture.md; backlog A-2). Kept free of server code so
// pages, forms and tests can import it.
import { blogIsShown } from "@/lib/env/blog";

/** The staff roles, in the order the roles screen lists them: the database's app_role values. */
export const ROLES = ["admin", "membership_manager", "moderator", "editor"] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrator",
  membership_manager: "Membership Manager",
  moderator: "Moderator",
  editor: "Editor",
};

// The digest is made from the blog's posts, so it's hidden with the blog (decision 0041).
const EDITOR_TASKS = blogIsShown()
  ? "Edits the website's content, manages members-only files and makes the monthly email digest."
  : "Edits the website's content and manages members-only files.";

/** What each role is for, as the roles screen and the volunteer guide (roles.md) describe it. */
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin:
    "Gives and removes roles, this one included, hides artist listings or shows them again, and keeps the level mapping for membership payments.",
  membership_manager:
    "Looks after member records: the member list, exports, check or cash payments, and the payment review list.",
  moderator: "Reviews classified listings before they go live.",
  editor: `${EDITOR_TASKS} Their Content Studio sign-in is set up separately, in Sanity.`,
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
