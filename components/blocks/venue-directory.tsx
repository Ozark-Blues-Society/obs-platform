import { BookingContactsNotice } from "@/components/members/booking-contacts-notice";
import { SectionHeading } from "@/components/ui/section-heading";
import { SIGN_IN_PATH } from "@/lib/site/navigation";
import { listDirectory, type DirectoryContact } from "@/sanity/content/directory";
import { venuePath } from "@/sanity/paths";
import { TableBlock } from "./list-blocks";

const CONTACT_COLUMN = "Booking contact";

/** "Sam Ortega · booking@example.com · (479) 555-0100", leaving out what isn't filled in. */
function contactText(contact: DirectoryContact | undefined): string {
  return [contact?.name, contact?.email, contact?.phone].filter(Boolean).join(" · ");
}

/**
 * A page's venue directory: a table block that fills itself from the Studio's Directory entries
 * (backlog M-9), searchable, as in the approved concept's Directory page. Everyone sees the venues,
 * each linked to its own page once it has a web address (V-3), their addresses and details
 * (decision 0024), and members with an active membership, at any level, their booking contacts too
 * (decision 0041). Anyone else gets a note saying who sees contacts, with a way to sign in for
 * visitors. sanity/content/directory.ts leaves contacts out on the server for everyone else, so
 * they never reach this component. It reads the request, so render it inside `<Suspense>`.
 */
export async function VenueDirectory({
  heading,
  returnTo,
}: {
  heading: string;
  /** This page's path, for coming back after signing in. */
  returnTo: string;
}) {
  const { contacts, visitor, entries } = await listDirectory();

  const notice = contacts ? undefined : (
    <BookingContactsNotice
      signInHref={visitor ? `${SIGN_IN_PATH}?next=${encodeURIComponent(returnTo)}` : undefined}
    />
  );
  if (entries.length === 0) {
    return (
      <div>
        <SectionHeading title={heading} />
        {notice}
        <p className="text-muted">No venues in the directory yet. Check back soon.</p>
      </div>
    );
  }

  const columns = [
    "Venue",
    "Address",
    ...(contacts ? [CONTACT_COLUMN] : []),
    "Capacity",
    "Pays",
    "Notes",
  ];
  const rows = entries.map((entry) => [
    entry.venue,
    entry.address ?? "",
    ...(contacts ? [contactText(entry.contact)] : []),
    entry.capacity ?? "",
    entry.pay ?? "",
    entry.notes ?? "",
  ]);
  return (
    <TableBlock
      heading={heading}
      columns={columns}
      rows={rows}
      links={entries.map((entry) => (entry.slug ? venuePath(entry.slug) : undefined))}
      searchLabel="Search the directory"
      notice={notice}
    />
  );
}
