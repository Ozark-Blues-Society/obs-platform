import { MembersOnlyLock } from "@/components/members/members-only-lock";
import { SectionHeading } from "@/components/ui/section-heading";
import { listDirectory } from "@/sanity/content/directory";
import { venuePath } from "@/sanity/paths";
import { TableBlock } from "./list-blocks";

const COLUMNS = ["Venue", "Address", "Phone", "Contact name", "Notes"];

/**
 * A page's venue directory: a table block that fills itself from the Studio's Directory entries
 * (backlog M-9), with the board's columns and a search box, for members with an active membership,
 * at any level (decision 0041). Each venue links to its own page once it has a web address (V-3).
 *
 * Anyone else gets the heading and a lock worded for why, with a way to join: no search box and no
 * rows, on a page for everyone too. sanity/content/directory.ts gives this component no rows for
 * them, so none reach their browser. It reads the request, so render it inside `<Suspense>`.
 */
export async function VenueDirectory({
  heading,
  returnTo,
}: {
  heading: string;
  /** This page's path, for coming back after signing in. */
  returnTo: string;
}) {
  const { access, entries } = await listDirectory();

  if (!access.allowed) {
    return (
      <div>
        <SectionHeading title={heading} />
        <MembersOnlyLock
          reason={access.reason}
          visibility={{ audience: "members" }}
          thing="directory"
          returnTo={returnTo}
          headingLevel={3}
        />
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <div>
        <SectionHeading title={heading} />
        <p className="text-muted">No venues in the directory yet. Check back soon.</p>
      </div>
    );
  }
  return (
    <TableBlock
      heading={heading}
      columns={COLUMNS}
      rows={entries.map((entry) => [
        entry.venue,
        entry.address ?? "",
        entry.phone ?? "",
        entry.contactName ?? "",
        entry.notes ?? "",
      ])}
      links={entries.map((entry) => (entry.slug ? venuePath(entry.slug) : undefined))}
      oneLine={["Phone"]}
      searchLabel="Search the directory"
    />
  );
}
