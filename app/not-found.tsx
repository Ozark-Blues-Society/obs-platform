import type { Metadata } from "next";
import { NOT_FOUND_TITLE, NotFoundContent } from "@/components/layout/not-found-content";
import SiteLayout from "./(site)/layout";

export const metadata: Metadata = { title: NOT_FOUND_TITLE };

// The 404 page for an address no route answers (backlog P-7), such as /blog/2019/old-post or
// /admin/no-such-screen. It renders outside app/(site)/, so it puts itself in the site's header and
// footer. A one-part address such as /old-page reaches the Studio pages' route instead, and a page
// that doesn't exist shows app/(site)/not-found.tsx, the same page inside the same layout. An admin
// screen's notFound() shows app/admin/not-found.tsx, inside the admin menu.
export default function NotFound() {
  return (
    <SiteLayout>
      <NotFoundContent />
    </SiteLayout>
  );
}
