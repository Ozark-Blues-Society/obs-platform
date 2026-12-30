import { shortAddress } from "@/lib/artists/artist-listing-state";
import type { ArtistContact } from "@/lib/artists/directory-state";
import { cx } from "@/lib/cx";
import { telHref } from "@/lib/site/navigation";

/**
 * How to reach an act, as its artist published it: the email address, phone number, website and
 * social pages, each a link. Every web address starts with http(s): the database takes no other.
 */
export function ArtistContacts({
  actName,
  contact: { contactEmail, contactPhone, website, socialLinks },
  className,
}: {
  actName: string;
  contact: ArtistContact;
  className?: string;
}) {
  const phone = contactPhone && telHref(contactPhone);
  return (
    <ul aria-label={`How to reach ${actName}`} className={cx("text-sm wrap-anywhere", className)}>
      {contactEmail && (
        <li className="py-0.5">
          <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
        </li>
      )}
      {contactPhone && (
        <li className="py-0.5">{phone ? <a href={phone}>{contactPhone}</a> : contactPhone}</li>
      )}
      {[website, ...socialLinks].map(
        (address, i) =>
          address && (
            <li key={i} className="py-0.5">
              <a href={address}>{shortAddress(address)}</a>
            </li>
          ),
      )}
    </ul>
  );
}
