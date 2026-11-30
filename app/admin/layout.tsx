import { MEMBERS_PATH } from "@/lib/admin/members-state";
import { MODERATION_PATH } from "@/lib/listings/moderation-state";
import { PAYMENT_REVIEW_PATH } from "@/lib/zeffy/review-state";
import { AdminNavLink } from "./admin-nav-link";

// The admin screens' shell, after the concept's "OBS Admin" (docs/design/prototype.html): a menu
// down the side on wide screens, a row of links above the page on phones. Each page checks the
// member's role itself, because a layout doesn't render again on every navigation.
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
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
          <li>
            <AdminNavLink href="/admin/digest">Monthly digest</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href={MODERATION_PATH}>Classifieds queue</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href={PAYMENT_REVIEW_PATH}>Payment review</AdminNavLink>
          </li>
          <li>
            <AdminNavLink href="/">View the website</AdminNavLink>
          </li>
        </ul>
      </nav>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
