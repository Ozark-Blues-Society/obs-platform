"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";

type AdminNavLinkProps = { href: string; children: ReactNode };

/** A link in the admin menu, marked as the current page when it is. */
export function AdminNavLink(props: AdminNavLinkProps) {
  // The path marks the current page. On a route whose path is only known per request, such as a
  // member's page (/admin/members/<id>), reading it suspends, and this fallback (the same link,
  // unmarked) is prerendered, as the site's header does.
  return (
    <Suspense fallback={<AdminNavLinkView {...props} current={false} />}>
      <CurrentAdminNavLink {...props} />
    </Suspense>
  );
}

function CurrentAdminNavLink(props: AdminNavLinkProps) {
  return <AdminNavLinkView {...props} current={usePathname() === props.href} />;
}

function AdminNavLinkView({ href, children, current }: AdminNavLinkProps & { current: boolean }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className="block rounded-md px-2 py-1.5 text-sm text-muted-on-dark no-underline hover:bg-white/8 hover:text-white aria-[current=page]:bg-white/8 aria-[current=page]:font-semibold aria-[current=page]:text-white"
    >
      {children}
    </Link>
  );
}
