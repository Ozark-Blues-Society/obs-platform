import Link from "next/link";
import { leadsToHiddenBlog } from "@/lib/env/blog";
import { CONTACT_PATH, JOIN_PATH } from "@/lib/site/navigation";
import { BLOG_PATH, EVENTS_PATH } from "@/sanity/paths";
import { PageHeader } from "./page-header";

/** The browser tab's title on the 404 page (docs/accessibility-review.md, finding A8). */
export const NOT_FOUND_TITLE = "Page not found · Ozark Blues Society";

const PLACES = [
  { label: "The home page", href: "/" },
  { label: "The events calendar", href: EVENTS_PATH },
  { label: "The blog", href: BLOG_PATH },
  { label: "Membership", href: JOIN_PATH },
  { label: "Contact the Society", href: CONTACT_PATH },
];

/**
 * What the 404 page says (backlog P-7), inside the site's header and footer: an address with no
 * page, or a page, post, event or listing that doesn't exist (or no longer does). Links from the
 * Society's old website land here too until the redirects map sends them on.
 */
export function NotFoundContent() {
  return (
    <>
      <PageHeader title="Page not found" intro="This page could not be found." />
      <div className="mx-auto w-full max-w-site px-gutter pt-8 pb-section">
        <p className="max-w-prose">
          It may have moved when the Society&rsquo;s website changed, or there may be a typo in the
          address. Try one of these instead:
        </p>
        <ul className="mt-4 flex flex-col gap-2">
          {PLACES.filter(({ href }) => !leadsToHiddenBlog(href)).map((place) => (
            <li key={place.href}>
              <Link href={place.href}>{place.label}</Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
