import { MAIN_CONTENT_ID, SkipLink } from "@/components/layout/skip-link";
import { ADMIN_ARTISTS_PATH } from "@/lib/admin/artist-listings-state";
import { MEMBERS_PATH } from "@/lib/admin/members-state";
import { blogIsShown } from "@/lib/env/blog";
import { MODERATION_PATH } from "@/lib/listings/moderation-state";
import { PAYMENT_REVIEW_PATH } from "@/lib/zeffy/review-state";
import { AdminNavLink } from "./admin-nav-link";

// The admin screens' shell, after the concept's "OBS Admin" (docs/design/prototype.html): a menu
// down the side on wide screens, a row of links above the page on phones. Each page checks the
// member's role itself, because a layout doesn't render again on every navigation. As on the site
// (app/(site)/layout.tsx), the skip link is the first stop and goes past the menu to the page's
// <main>, which is here, so pages render their content without a <main> of their own. There's no
// footer, so <main> keeps the room at the end of the page for Netlify's badge (decision 0038).
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <SkipLink />
      <nav aria-label="Admin" className="bg-primary-dark px-4 py-3 md:w-56 md:shrink-0 md:py-6">
        <p className="px-2 font-serif text-lg text-white">OBS Admin</p>
        <ul className="mt-2 flex flex-wrap gap-1 md:mt-4 md:flex-col">
          <li>
            <AdminNavLink href={MEMBERS_PATH}>Members</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href="/admin/roles">Roles</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href="/admin/files">Members-only files</AdminNavLink>
          </li>
          {blogIsShown() && (
            <li>
              <AdminNavLink href="/admin/digest">Monthly digest</AdminNavLink>
            </li>
          )}
          <li>
            <AdminNavLink href={MODERATION_PATH}>Classifieds queue</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href={ADMIN_ARTISTS_PATH}>Artist Directory</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href={PAYMENT_REVIEW_PATH}>Payment review</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href="/">View the website</AdminNavLink>
          </li>
        </ul>
      </nav>
      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        className="flex min-w-0 flex-1 flex-col pb-netlify-badge outline-none"
      >
        {children}
      </main>
    </div>
  );
}
