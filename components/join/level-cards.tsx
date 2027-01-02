import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import type { LevelBenefits } from "@/lib/join/benefits";
import type { ZeffyForm } from "@/lib/join/zeffy-form";
import { cx } from "@/lib/cx";
import { AGE_RULE, formatDues, LEVEL_DUES, type LevelDues } from "@/lib/members/levels";
import { levelTitle } from "@/lib/members/membership";
import type { MembershipLevel } from "@/sanity/schemas/options";

/** Where a card's Join button goes, and the option to choose there. */
type Join = { url: string; choose: string };

/**
 * What Artists should know before they pay (decision 0041): their listing in the Artist Directory is
 * public. Zeffy's form asks them about it in the words of the launch runbook's step 8.2.
 */
const ARTIST_NOTE =
  "The Artist Directory is public: anyone can see your listing, with the contact details you put in it. Zeffy’s form asks whether you want one, and you can change your mind on My Account.";

/** The levels on the membership form: every one but Sponsor, which has a form of its own. */
const FORM_LEVELS = LEVEL_DUES.filter(({ level }) => level !== "sponsor");

/**
 * The levels new members choose from on the Join page (backlog M-4): Individual and Artist
 * (decision 0041), each with its yearly price, who it's for, its benefits, and a Join button to the
 * Society's membership form on Zeffy (decision 0007). Sponsor is apart, below: SponsorCard.
 *
 * The Join buttons are links. Zeffy can't preselect a level from a link or an embed, so each card
 * names the option to choose on the form, whose rates Zeffy names like the levels. Without a form
 * address in Site settings the cards have no buttons, and a marked placeholder says joining online
 * opens soon. The age rule stands above the cards either way, and Artist's card says that its
 * directory listing is public.
 */
export function LevelCards({
  benefits,
  form,
  unavailable,
}: {
  benefits: Record<MembershipLevel, LevelBenefits>;
  /** The membership form: none until an editor adds its address in Site settings. */
  form?: ZeffyForm;
  /** Site settings couldn't be loaded, so the benefits and the forms are missing for now. */
  unavailable?: boolean;
}) {
  return (
    <>
      {unavailable ? (
        <p
          role="alert"
          className="mt-5 max-w-prose rounded-lg border border-danger bg-danger-soft p-4"
        >
          The benefits and the Join buttons can&rsquo;t be shown right now. Please try again in a
          few minutes.
        </p>
      ) : form ? (
        <p className="mt-2 max-w-prose">
          Press Join on the level you want. It opens the Society&rsquo;s form on Zeffy, the service
          that takes our payments. Choose the option the card names, and pay. On the form you can
          choose whether your membership renews by itself each year.
        </p>
      ) : (
        <div className="mt-5 max-w-prose rounded-card border-2 border-dashed border-line-strong p-5">
          <Tag tone="accent">Placeholder</Tag>
          <p className="mt-2">
            Online joining opens soon. The Join buttons appear here once the Society&rsquo;s
            membership form is ready.
          </p>
        </div>
      )}
      <p className="mt-4 max-w-prose">{AGE_RULE}</p>
      <ul className={CARD_GRID}>
        {FORM_LEVELS.map((dues) => (
          <li key={dues.level} className="flex">
            <LevelCard
              dues={dues}
              benefits={benefits[dues.level]}
              note={dues.level === "artist" ? ARTIST_NOTE : undefined}
              join={form && { url: form.url, choose: `On Zeffy’s form, choose ${dues.title}.` }}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The Sponsor level, in a section of its own on the Join page: its Join button goes to the sponsor
 * form, because sponsors have their own Zeffy campaign, with a rate for each sponsor tier (decision
 * 0026). Until that form's address is in Site settings, a marked placeholder takes its place.
 */
export function SponsorCard({
  benefits,
  form,
  unavailable,
}: {
  benefits: Record<MembershipLevel, LevelBenefits>;
  /** The sponsor form: none until an editor adds its address in Site settings. */
  form?: ZeffyForm;
  /** Site settings couldn't be loaded, so whether there's a form isn't known. */
  unavailable?: boolean;
}) {
  const dues = LEVEL_DUES.find(({ level }) => level === "sponsor")!;
  return (
    <div className={CARD_GRID}>
      <LevelCard
        dues={dues}
        benefits={benefits.sponsor}
        join={form && { url: form.url, choose: "On Zeffy’s sponsor form, choose your tier." }}
        soon={!form && !unavailable}
      />
    </div>
  );
}

const CARD_GRID = "mt-6 grid gap-5 sm:grid-cols-2";

function LevelCard({
  dues: { title, pricePerYear, forWhom },
  benefits,
  note,
  join,
  soon,
}: {
  dues: LevelDues;
  benefits: LevelBenefits;
  /** Something to know before joining at this level. */
  note?: string;
  join?: Join;
  /** The Sponsor card while the sponsor form has no address: a marked placeholder, no button. */
  soon?: boolean;
}) {
  return (
    <Card className="flex w-full flex-col p-5.5">
      {/* The concept's eyebrow: the level's name in small sans-serif capitals. */}
      <h3 className="font-sans text-eyebrow text-accent-dark uppercase">{title}</h3>
      <p className="mt-2 font-serif text-[min(2.375rem,13vw)] leading-none">
        <span>{formatDues(pricePerYear)}</span>
        <span aria-hidden="true" className="font-sans text-small text-muted">
          /year
        </span>
        <span className="sr-only"> a year</span>
      </p>
      <p className="mt-2 text-sm text-muted">{forWhom}</p>
      {benefits.includes && (
        <p className="mt-4 text-sm font-semibold">
          Everything in {levelTitle(benefits.includes)}
          {benefits.benefits.length > 0 ? ", plus:" : ""}
        </p>
      )}
      {benefits.benefits.length > 0 && (
        <ul
          className={cx(benefits.includes ? "mt-1.5" : "mt-4", "list-disc space-y-1 pl-5 text-sm")}
        >
          {benefits.benefits.map((benefit) => (
            <li key={benefit.key}>{benefit.text}</li>
          ))}
        </ul>
      )}
      {note && <p className="mt-4 text-sm">{note}</p>}
      {join ? (
        <div className="mt-auto pt-5">
          <a href={join.url} className={buttonClasses({ variant: "dark", size: "sm" })}>
            Join as {title} <span className="sr-only">(opens Zeffy)</span>
          </a>
          <p className="mt-2 text-small text-muted">{join.choose}</p>
        </div>
      ) : (
        soon && (
          <div className="mt-auto pt-5">
            {/* A dashed rule rather than a padded box: at twice the text size on a phone, the tag
                needs the card's whole width. */}
            <div className="border-t-2 border-dashed border-line-strong pt-4">
              <Tag tone="accent">Placeholder</Tag>
              <p className="mt-2 text-small">
                Sponsor sign-up opens soon. The Join button appears here once the Society&rsquo;s
                sponsor form on Zeffy is ready.
              </p>
            </div>
          </div>
        )
      )}
    </Card>
  );
}
