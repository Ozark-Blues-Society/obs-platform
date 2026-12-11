import Link from "next/link";
import { TableBlock } from "@/components/blocks/list-blocks";
import { Prose } from "@/components/blocks/prose";
import { BookingContactsNotice } from "@/components/members/booking-contacts-notice";
import { PageTemplate } from "@/components/templates/page-template";
import { SIGN_IN_PATH } from "@/lib/site/navigation";
import { PreviewBar } from "../preview-bar";
import { DIRECTORY, DIRECTORY_VIEWS, type DirectoryView } from "../sample-content";

/**
 * The Directory template, with the venue directory, as each kind of visitor sees it: everyone sees
 * the venues, their addresses and details, and only Band, Business and Sponsor members see booking
 * contacts (docs/spec/board-decisions.md §1, decision 0024). The real directory leaves out on the
 * server whatever the viewer may not see (M-9); these sample pages show the three results.
 */
export function DirectoryPreview({ view }: { view: DirectoryView }) {
  const withContacts = view === "contacts";
  const columns = DIRECTORY.columns.filter(
    (_, index) => withContacts || index !== DIRECTORY.contactColumn,
  );
  const rows = DIRECTORY.rows.map((row) =>
    row.filter((_, index) => withContacts || index !== DIRECTORY.contactColumn),
  );
  const signInHref =
    view === "visitor"
      ? `${SIGN_IN_PATH}?next=${encodeURIComponent(DIRECTORY_VIEWS.contacts.href)}`
      : undefined;

  return (
    <>
      <PreviewBar current="directory" directoryView={view} />
      <PageTemplate title={DIRECTORY.title} intro={DIRECTORY.intro}>
        <TableBlock
          heading="Venues"
          columns={columns}
          rows={rows}
          searchLabel="Search the directory"
          notice={!withContacts && <BookingContactsNotice signInHref={signInHref} />}
        />
        <Prose>
          <p>
            Know a venue we’re missing, or see something out of date?{" "}
            <Link href="/contact">Tell us</Link> and an editor will update the directory.
          </p>
        </Prose>
      </PageTemplate>
    </>
  );
}
