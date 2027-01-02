import Link from "next/link";
import type { ComponentProps } from "react";
import { ArriveAt } from "@/components/layout/arrive-at";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { cx } from "@/lib/cx";
import { categoryTitle, formatPrice, photoCount } from "@/lib/listings/moderation-state";
import type { ListingDetail } from "@/lib/listings/public-state";
import { CLASSIFIEDS_PATH, telHref } from "@/lib/site/navigation";
import { formatSocietyDate } from "@/lib/society-time";
import { ContactForm } from "./contact-form";

type ListingViewProps = {
  listing: ListingDetail;
  /** The contact form's Server Function, made by the page for this listing. */
  contact: ComponentProps<typeof ContactForm>["action"];
};

/**
 * A live listing's own page (backlog K-3): its category, title, price, photos and details, who
 * posted it and when, and how to reach the poster. The poster's email address never reaches the
 * page: whoever sees the listing writes through the site (decision 0009). A poster who asked for
 * calls shows them their phone number instead, signed in or not (decision 0025).
 *
 * Members write titles and details, and a long web address is common in classifieds, so both wrap
 * anywhere rather than widen the page.
 */
export function ListingView({ listing, contact }: ListingViewProps) {
  const { title, price, photos, poster } = listing;
  return (
    <>
      <PageHeader
        title={<span className="block wrap-break-word">{title}</span>}
        eyebrow={categoryTitle(listing.category)}
      />
      <div className="mx-auto grid w-full max-w-site gap-8 px-gutter py-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <article className="min-w-0">
          {price !== null && <p className="text-lead font-semibold">{formatPrice(price)}</p>}
          {photos.length > 0 && (
            // The second and third of three share a row, so the details aren't far down the page.
            <ul className="mt-4 grid grid-cols-2 items-start gap-3">
              {photos.map((url, index) => (
                <li
                  key={url}
                  className={cx(
                    (photos.length < 3 || index === 0) && "col-span-2",
                    photos.length === 2 && "sm:col-span-1",
                  )}
                >
                  {/* A private photo through a short-lived link, so not next/image: its optimizer
                      would fetch the photo and keep it at an address anyone could open. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={`The poster's photo${photoCount(index, photos)} for “${title}”`}
                    className="max-h-112 w-auto max-w-full rounded-card border border-line object-contain"
                  />
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 max-w-prose whitespace-pre-line wrap-break-word">{listing.body}</p>
          <p className="mt-4 text-small wrap-break-word text-muted">
            Posted by {poster ?? "a member"} on{" "}
            <time dateTime={listing.postedAt}>{formatSocietyDate(listing.postedAt)}</time>
          </p>
          <p className="mt-8">
            <Link href={CLASSIFIEDS_PATH}>See all listings</Link>
          </p>
        </article>
        {/* Its text names the poster, whose first name can be one long word, and the answer after
            sending holds the sender's address too. On a phone it's a grid item in an auto column:
            wrap-anywhere lets its text shrink to fit, and min-w-0 lets the answer's box, which sets
            its own wrap-break-word, wrap at the column's width. A card's Contact button leads here.
            On a computer that's beside the listing, and the large scroll margin keeps the title in
            view. */}
        <Card
          as="section"
          id="contact"
          aria-labelledby="contact-heading"
          className="min-w-0 scroll-mt-6 p-5 wrap-anywhere lg:col-start-2 lg:scroll-mt-[66vh]"
        >
          <h2 id="contact-heading" className="text-h3">
            Contact the poster
          </h2>
          <ContactPoster listing={listing} contact={contact} />
        </Card>
        <ArriveAt id="contact" />
      </div>
    </>
  );
}

function ContactPoster({ listing, contact }: ListingViewProps) {
  const who = listing.poster ?? "the poster";
  switch (listing.contact.kind) {
    case "own":
      return (
        <p className="mt-2">
          This is your listing. People contact you the way you chose when you posted it.
        </p>
      );
    case "phone": {
      const { phone } = listing.contact;
      const href = telHref(phone);
      return (
        <>
          <p className="mt-2">{who} asked to be contacted by phone:</p>
          <p className="mt-2 text-lead font-semibold">
            {href ? <a href={href}>{phone}</a> : phone}
          </p>
        </>
      );
    }
    case "message":
      return (
        <ContactForm action={contact} poster={listing.poster} defaults={listing.contact.defaults} />
      );
  }
}
