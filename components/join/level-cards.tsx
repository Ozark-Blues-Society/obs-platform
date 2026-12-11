import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import type { LevelBenefits } from "@/lib/join/benefits";
import type { ZeffyForm } from "@/lib/join/zeffy-form";
import { cx } from "@/lib/cx";
import { formatDues, LEVEL_DUES } from "@/lib/members/levels";
import { levelTitle } from "@/lib/members/membership";
import type { MembershipLevel } from "@/sanity/schemas/options";

/** Where a card's Join button goes, and the option to choose there. */
type Join = { url: string; choose: string };

/**
 * The membership levels on the Join page (backlog M-4): each level's yearly price, who it's for,
 * its benefits, and a Join button to the Society's membership form on Zeffy (decision 0007), or for
 * Sponsor to its sponsor form: sponsors have their own Zeffy campaign, a rate for each sponsor tier
 * (decision 0026).
 *
 * The Join buttons are links. Zeffy can't preselect a level from a link or an embed, so each card
 * names the option to choose on the form, whose rates Zeffy names like the levels (Individual, Band,
 * Business). Without a form address in Site settings the cards have no buttons, and a marked
 * placeholder says joining online opens soon. The Sponsor card has a marked placeholder of its own
 * until the sponsor form's address is set.
 */
export function LevelCards({
  benefits,
  form,
  sponsorForm,
  unavailable,
}: {
  benefits: Record<MembershipLevel, LevelBenefits>;
  /** The membership form: none until an editor adds its address in Site settings. */
  form?: ZeffyForm;
  /** The sponsor form, for the Sponsor card: none until an editor adds its address. */
  sponsorForm?: ZeffyForm;
  /** Site settings couldn't be loaded, so the benefits and the forms are missing for now. */
  unavailable?: boolean;
}) {
  const joinFor = (level: MembershipLevel, title: string): Join | undefined => {
    if (level === "sponsor") {
      return (
        sponsorForm && {
          url: sponsorForm.url,
          choose: "On Zeffy’s sponsor form, choose your tier.",
        }
      );
    }
    return form && { url: form.url, choose: `On Zeffy’s form, choose ${title}.` };
  };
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
      <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {LEVEL_DUES.map((dues) => (
          <LevelCard
            key={dues.level}
            title={dues.title}
            price={dues.pricePerYear}
            forWhom={dues.forWhom}
            benefits={benefits[dues.level]}
            join={joinFor(dues.level, dues.title)}
            soon={dues.level === "sponsor" && !sponsorForm && !unavailable}
          />
        ))}
      </ul>
    </>
  );
}

function LevelCard({
  title,
  price,
  forWhom,
  benefits,
  join,
  soon,
}: {
  title: string;
  price: number;
  forWhom: string;
  benefits: LevelBenefits;
  join?: Join;
  /** The Sponsor card while the sponsor form has no address: a marked placeholder, no button. */
  soon?: boolean;
}) {
  return (
    <Card as="li" className="flex flex-col p-5.5">
      {/* The concept's eyebrow: the level's name in small sans-serif capitals. */}
      <h3 className="font-sans text-eyebrow text-accent-dark uppercase">{title}</h3>
      <p className="mt-2 font-serif text-[2.375rem] leading-none">
        <span>{formatDues(price)}</span>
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
