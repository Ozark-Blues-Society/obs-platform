import { useId, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { DateBlock } from "@/components/ui/date-block";
import { Tag } from "@/components/ui/tag";
import { cx } from "@/lib/cx";
import { POSTED_BY, type PostedBy } from "@/lib/events/posted-by";
import { eventDateParts } from "@/lib/society-time";

export type HeroLink = { label: string; href: string };

export type NextUpEvent = {
  title: string;
  /** The event's page. */
  href: string;
  /** When it starts (an ISO date-time), shown in the Society's time zone. */
  startsAt: string | Date;
  /** The venue's name. Leave it out where the viewer may not see it (a members-only event). */
  venue?: string;
  /** Adds a "Members only" tag. */
  membersOnly?: boolean;
  /** Who posted it: the date block's color and mark. */
  postedBy?: PostedBy;
};

type HomeHeroProps = {
  /** The page's level-1 heading. */
  heading: string;
  /** A short label above the heading. */
  eyebrow?: string;
  /** A sentence or two under the heading. */
  intro?: string;
  /** The main call to action (gold), and any others (outlined) after it. */
  primaryAction: HeroLink;
  otherActions?: HeroLink[];
  /** The soonest event, in the "Next up" panel. */
  nextEvent?: NextUpEvent;
  /**
   * A photo of players on stage (for example `next/image` with `fill`), in its own colors: above
   * the headline on a phone, beside it on a wider screen.
   */
  photo?: ReactNode;
};

/** The top of the home page: the Society's headline, its calls to action and the next event. */
export function HomeHero({
  heading,
  eyebrow,
  intro,
  primaryAction,
  otherActions,
  nextEvent,
  photo,
}: HomeHeroProps) {
  return (
    <div className="relative isolate overflow-hidden bg-primary-dark text-white">
      {/* On a wider screen it runs to the window's right edge, as far as the page's own width; on a
          very wide one it stays beside the text. The page's blue covers it where the text starts and
          at its foot, where the Next up panel is (photo-hero, app/globals.css). */}
      {photo && (
        <div
          aria-hidden="true"
          className="photo-hero absolute inset-x-0 top-0 -z-10 h-80 md:right-[max(0px,calc(50%-45rem))] md:left-auto md:h-160 md:w-[min(62%,56rem)]"
        >
          {photo}
        </div>
      )}
      {/* On a phone, one column as wide as the screen: an auto-sized one would grow with a large text
          size, past the screen's edge, where the hero cuts the text off. */}
      <div
        className={cx(
          "mx-auto grid max-w-site grid-cols-1 items-center gap-10 px-gutter pb-3 md:min-h-188 md:pt-14 md:pb-11 md:grid-cols-[1.3fr_1fr]",
          photo ? "pt-72" : "pt-14",
        )}
      >
        {/* The intro wraps before the photo's bright part, 43vw across, so it would stay readable
            over a white photo too. The outlined buttons can reach further, most of all in a wide
            fallback font, so they have the page's blue behind them. */}
        <div>
          {eyebrow && <p className="text-eyebrow text-accent uppercase">{eyebrow}</p>}
          <h1 className="mt-3.5 max-w-[8.2em]">{heading}</h1>
          {intro && (
            <p className="mt-5 max-w-md text-lead text-balance text-muted-on-dark md:max-w-[min(28rem,43vw-1.25rem)]">
              {intro}
            </p>
          )}
          <div className="mt-7 flex flex-wrap gap-3 md:max-xl:max-w-[43vw]">
            <ButtonLink href={primaryAction.href}>{primaryAction.label}</ButtonLink>
            {otherActions?.map(({ label, href }) => (
              <div key={href} className="flex rounded-full bg-primary-dark">
                <ButtonLink href={href} variant="ghost">
                  {label}
                </ButtonLink>
              </div>
            ))}
          </div>
        </div>
        {nextEvent && <NextUp event={nextEvent} />}
      </div>
    </div>
  );
}

function NextUp({ event }: { event: NextUpEvent }) {
  const headingId = useId();
  const { time } = eventDateParts(event.startsAt);
  return (
    // At the photo's foot on a wider screen, below the players and their instruments. Solid, so
    // nothing of the photo shows through behind its text.
    <section
      aria-labelledby={headingId}
      className="rounded-card border border-transparent bg-surface px-5 pt-4 pb-4.5 md:self-end"
    >
      <h2 id={headingId} className="font-sans text-eyebrow text-accent uppercase">
        Next up
      </h2>
      {/* The event's name sits beside the date, or under it when there isn't room for both, as at
          a large text size on a phone. */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <DateBlock
          startsAt={event.startsAt}
          postedBy={event.postedBy}
          className="w-17 rounded-md py-2 text-[0.9375rem]"
        />
        <div className="min-w-0 flex-[1_1_8rem]">
          {event.membersOnly && (
            <p className="mb-1">
              <Tag tone="accent">Members only</Tag>
            </p>
          )}
          <h3>{event.title}</h3>
          <p className="mt-1 text-small text-muted-on-dark">
            {[event.venue, time].filter(Boolean).join(" · ")}
          </p>
          {/* The date block's color and mark say it to the eye. */}
          {event.postedBy && <p className="sr-only">Posted by {POSTED_BY[event.postedBy]}</p>}
        </div>
        <ButtonLink href={event.href} variant="ghost" size="sm" className="w-full sm:w-auto">
          Details<span className="sr-only">: {event.title}</span>
        </ButtonLink>
      </div>
    </section>
  );
}
