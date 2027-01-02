import { cx } from "@/lib/cx";
import type { PostedBy } from "@/lib/events/posted-by";
import { eventDateParts, eventWeekday } from "@/lib/society-time";
import { PostedByMark } from "./posted-by-mark";

type DateBlockProps = {
  /** When the event starts (an ISO date-time), shown in the Society's time zone. */
  startsAt: string | Date;
  /** Who posted it. Leave it out where that isn't said: the block is gold, without a mark. */
  postedBy?: PostedBy;
  /** Its size and corners. */
  className?: string;
};

/**
 * An event's date as a solid block, gold for the Society's events and lilac for a member's. The mark
 * beside the weekday, the same as in the key, tells the two apart without the color. Screen readers
 * get the date only, so say who posted the event in words next to it.
 */
export function DateBlock({ startsAt, postedBy, className }: DateBlockProps) {
  const { iso, month, day } = eventDateParts(startsAt);
  return (
    // Read as "Sat Dec 19", shown with the day large between the two.
    <time
      dateTime={iso}
      className={cx(
        "flex flex-none flex-col items-center justify-center gap-1 text-primary-dark",
        postedBy === "member" ? "bg-member" : "bg-society",
        className,
      )}
    >
      <span className="flex items-center gap-1 text-tag uppercase">
        {postedBy && <PostedByMark postedBy={postedBy} plain className="size-3" />}
        {eventWeekday(startsAt)}
      </span>
      <span className="order-2 text-tag uppercase">{month}</span>
      <span className="order-1 font-serif text-[2em] leading-none font-semibold">{day}</span>
    </time>
  );
}
