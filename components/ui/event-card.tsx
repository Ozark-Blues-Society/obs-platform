import Link from "next/link";
import type { ReactNode } from "react";
import { POSTED_BY, type PostedBy } from "@/lib/events/posted-by";
import { eventDateParts } from "@/lib/society-time";
import { Card } from "./card";
import { cardLinkClasses } from "./card-link";
import { DateBlock } from "./date-block";
import { PostedByMark } from "./posted-by-mark";
import { Tag } from "./tag";

type EventCardProps = {
  title: string;
  /** The event's page. The whole card links there. */
  href: string;
  /** When it starts (an ISO date-time). The card shows it in the Society's time zone. */
  startsAt: string | Date;
  /** The category's title, for example "Concert". */
  category?: string;
  /** Adds a "Weekly" or "Monthly" tag to a repeating event. */
  repeats?: "weekly" | "monthly";
  /** Adds a "Members only" tag. */
  membersOnly?: boolean;
  /** The venue's name. Leave it out where the viewer may not see it. */
  venue?: string;
  /** The price as editors wrote it: "$15", "Free". */
  price?: string;
  /** The members' price, for example "$10". */
  memberPrice?: string;
  /** Adds a line saying who posted it, with the mark the Events page's key explains. */
  postedBy?: PostedBy;
  /** A photo that fills a small square under the date, such as the artist's (<ArtistPhoto>). */
  photo?: ReactNode;
  headingLevel?: 2 | 3;
};

/**
 * An event in a list: a solid date block, with a photo under it if there is one, tags, the title,
 * where and when, the price and who posted it.
 */
export function EventCard({
  title,
  href,
  startsAt,
  category,
  repeats,
  membersOnly = false,
  venue,
  price,
  memberPrice,
  postedBy,
  photo,
  headingLevel = 3,
}: EventCardProps) {
  const { time } = eventDateParts(startsAt);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const priceLine = [price, memberPrice && `Members ${memberPrice}`].filter(Boolean).join(" · ");
  const hasTags = membersOnly || Boolean(category) || Boolean(repeats);

  return (
    <Card as="article" className="relative flex flex-wrap gap-3.5 p-4">
      <div className="flex w-15 flex-none flex-col gap-2">
        <DateBlock
          startsAt={startsAt}
          postedBy={postedBy}
          className="rounded-md py-2 text-[0.9375rem]"
        />
        {photo && (
          <div className="aspect-square overflow-hidden rounded-md bg-primary-dark">{photo}</div>
        )}
      </div>
      {/* Beside the date, or under it when there isn't room for both, as at a large text size on a
          phone. */}
      <div className="min-w-0 flex-[1_1_8rem]">
        {hasTags && (
          <p className="mb-1.5 flex flex-wrap gap-1">
            {membersOnly && <Tag tone="accent">Members only</Tag>}
            {category && <Tag>{category}</Tag>}
            {repeats && <Tag tone="muted">{repeats === "weekly" ? "Weekly" : "Monthly"}</Tag>}
          </p>
        )}
        <Heading className="text-[1.0625rem] leading-snug tracking-normal">
          <Link href={href} className={cardLinkClasses}>
            {title}
          </Link>
        </Heading>
        <p className="mt-1 text-sm text-muted">{[venue, time].filter(Boolean).join(" · ")}</p>
        {priceLine && <p className="mt-0.5 text-sm">{priceLine}</p>}
        {postedBy && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
            <PostedByMark postedBy={postedBy} className="size-4" />
            Posted by {POSTED_BY[postedBy]}
          </p>
        )}
      </div>
    </Card>
  );
}
