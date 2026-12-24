import Link from "next/link";
import { useId, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import {
  ACCOUNT_PATH,
  DONATE_PATH,
  JOIN_PATH,
  SPONSORS_PATH,
  type NavLink,
} from "@/lib/site/navigation";
import { EVENTS_PATH } from "@/sanity/paths";
import type { FooterSettings } from "@/sanity/site-chrome";

/** Where some questions are answered already, so people can find out without waiting for a reply. */
const ANSWERED_ELSEWHERE: (NavLink & { what: string })[] = [
  { what: "Joining or renewing", label: "Membership", href: JOIN_PATH },
  {
    what: "Your membership, your details and your email choices",
    label: "My Account",
    href: ACCOUNT_PATH,
  },
  { what: "Shows, jams and other events", label: "Events", href: EVENTS_PATH },
  { what: "Sponsoring the Society", label: "Sponsors", href: SPONSORS_PATH },
  { what: "Giving to the Society", label: "Donate", href: DONATE_PATH },
];

/**
 * The Contact page's main part (backlog P-7): the Society's email address, phone number and
 * mailing address, and its social media pages. They're the footer's Site settings, so editors
 * enter them once. Until at least one way to reach the Society is filled in, a box marked
 * Placeholder takes their place.
 */
export function ContactDetails({ settings }: { settings: FooterSettings }) {
  const { email, phone, mailingAddress, socialLinks } = settings;
  const detailsHeading = useId();
  const socialHeading = useId();
  const elsewhereHeading = useId();

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card as="section" aria-labelledby={detailsHeading} className="p-6">
        <h2 id={detailsHeading} className="text-h3">
          Reach the Society
        </h2>
        {email || phone || mailingAddress ? (
          <dl className="mt-4 flex flex-col gap-4">
            {email && <Detail term="Email" value={<a href={email.href}>{email.text}</a>} />}
            {phone && <Detail term="Phone" value={<a href={phone.href}>{phone.text}</a>} />}
            {mailingAddress && (
              <Detail
                term="Mailing address"
                value={<span className="whitespace-pre-line">{mailingAddress}</span>}
              />
            )}
          </dl>
        ) : (
          <div className="mt-4 rounded-card border-2 border-dashed border-line-strong p-5">
            <Tag tone="accent">Placeholder</Tag>
            <p className="mt-2">
              The Society&rsquo;s email address, phone number and mailing address appear here once
              they&rsquo;re ready.
            </p>
          </div>
        )}
        {socialLinks.length > 0 && (
          <section aria-labelledby={socialHeading} className="mt-6">
            <h3 id={socialHeading}>Follow the Society</h3>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
              {socialLinks.map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Card>
      <section aria-labelledby={elsewhereHeading} className="p-6 lg:p-0">
        <h2 id={elsewhereHeading} className="text-h3">
          Answers on this site
        </h2>
        <ul className="mt-4 flex flex-col gap-3">
          {ANSWERED_ELSEWHERE.map((item) => (
            <li key={item.href}>
              <span className="block text-small text-muted">{item.what}</span>
              <Link href={item.href}>{item.label}</Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Detail({ term, value }: { term: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-small text-muted">{term}</dt>
      {/* An address too long for a phone's line breaks rather than running past the edge. */}
      <dd className="wrap-anywhere">{value}</dd>
    </div>
  );
}
