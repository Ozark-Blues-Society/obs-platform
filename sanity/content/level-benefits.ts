// What each membership level includes (board decisions §1): the site settings' benefits table
// (backlog C-1), for an email to one member, the welcome email (M-5). The table is public (the Join
// page shows it), so this reads it with the server's client, published content only, without
// preview markers, and outside any page request: the Zeffy webhook sends the welcome email after it
// has answered Zeffy.
import "server-only";
import type { MembershipLevel } from "@/sanity/schemas/options";
import { isConfigured } from "../env";
import { client } from "../live";
import { namesLevel } from "./stored-levels";

/** The benefits rows whose levels include $level, in the table's order. */
export const LEVEL_BENEFITS_QUERY = `*[_id == "siteSettings"][0].membershipBenefits[${namesLevel("$level")}].benefit`;

/** The benefits of `level`; empty when Sanity isn't set up. Throws when Sanity can't be read. */
export async function levelBenefits(level: MembershipLevel): Promise<string[]> {
  if (!isConfigured) return [];
  const rows = await client.fetch<unknown>(
    LEVEL_BENEFITS_QUERY,
    { level },
    { perspective: "published", stega: false },
  );
  return Array.isArray(rows)
    ? rows.filter((row): row is string => typeof row === "string" && row.trim() !== "")
    : [];
}
