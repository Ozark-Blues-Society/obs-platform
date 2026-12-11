import Link from "next/link";
import { MEMBERS_PATH } from "@/lib/admin/members-state";

// What a notFound() in an admin screen shows, such as the page of a member who doesn't exist
// (op-3ad.22): inside the admin layout, so the admin menu stays. A not-found file below the root
// has no title of its own, so a screen that can call notFound() says NOT_FOUND_TITLE in its own
// generateMetadata. An admin address no route answers (/admin/no-such-screen) gets the site's 404
// page instead (app/not-found.tsx).
export default function AdminNotFound() {
  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 sm:py-12">
      <h1>Page not found</h1>
      <p className="mt-4 text-muted">This page could not be found.</p>
      <p className="mt-4">
        There may be a typo in the address, or what it led to may have been deleted.{" "}
        <Link href={MEMBERS_PATH}>Back to the member list</Link>
      </p>
    </div>
  );
}
