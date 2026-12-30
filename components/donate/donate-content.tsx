import type { PortableTextBlock } from "next-sanity";
import { Prose } from "@/components/blocks/prose";
import { RichText } from "@/components/blocks/rich-text";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import type { ZeffyForm } from "@/lib/join/zeffy-form";

/**
 * The Donate page below its header (backlog P-6), as in the approved concept: what gifts pay for,
 * beside the Society's donation form on Zeffy (decision 0007). On a phone the form follows the
 * words. Under the form, a link to give through PayPal instead, if the Society has one (decision
 * 0041).
 *
 * All of it comes from Site settings. Until an editor writes the impact copy, a box marked
 * Placeholder shows the concept's examples (the board still owes the real ones); until the form's
 * address is there, a placeholder takes the form's place, as on the Join page.
 */
export function DonateContent({
  impact,
  form,
  paypalUrl,
  unavailable,
}: {
  /** What gifts pay for, as the editors wrote it: empty until they do. */
  impact: PortableTextBlock[];
  /** The donation form: none until an editor adds its address in Site settings. */
  form?: ZeffyForm;
  /** The Society's donation link on PayPal: without one, the page doesn't mention PayPal. */
  paypalUrl?: string;
  /** Site settings couldn't be loaded, so the words and the form are missing for now. */
  unavailable?: boolean;
}) {
  if (unavailable) {
    return (
      <p role="alert" className="max-w-prose rounded-lg border border-danger bg-danger-soft p-4">
        The donation form can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }
  return (
    // One column on a phone: an auto column would grow to the widest unbroken text. A word too long
    // for its column, such as a web address in the editors' words, breaks instead of running past
    // the screen's edge.
    <div className="grid grid-cols-1 items-start gap-7 wrap-break-word md:grid-cols-2">
      <section aria-labelledby="donate-impact-heading">
        <h2 id="donate-impact-heading">Where it goes</h2>
        {impact.length > 0 ? (
          <Prose className="mt-4">
            <RichText value={impact} />
          </Prose>
        ) : (
          <ImpactPlaceholder />
        )}
      </section>
      <section aria-labelledby="donate-form-heading">
        <h2 id="donate-form-heading" className="sr-only">
          Donation form
        </h2>
        {form ? <DonationForm form={form} /> : <FormPlaceholder />}
        {paypalUrl && (
          <p className="mt-4">
            Prefer PayPal? <a href={paypalUrl}>Give with PayPal</a>
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * Zeffy's donation form in a frame, as Zeffy embeds it, without its script: a script on the page
 * could read the page, a frame from zeffy.com can't. So the frame keeps one height, and a long step
 * of the form scrolls inside it. The link under it opens the form's own page on Zeffy, which also
 * shows the form's description and logo, for anyone the frame doesn't suit.
 */
function DonationForm({ form }: { form: ZeffyForm }) {
  return (
    <>
      <Card className="overflow-hidden">
        <iframe
          src={form.embedUrl}
          title="Donation form on Zeffy"
          // Apple Pay and Google Pay in the form, as Zeffy's own embed code allows.
          allow="payment"
          loading="lazy"
          className="block h-[44rem] w-full border-0"
        />
      </Card>
      <p className="mt-3 text-small text-muted">
        The form is Zeffy&rsquo;s, the service that takes our payments. If it doesn&rsquo;t show,{" "}
        <a href={form.url}>open the donation form on Zeffy</a>.
      </p>
    </>
  );
}

function FormPlaceholder() {
  return (
    <div className="rounded-card border-2 border-dashed border-line-strong p-5">
      <Tag tone="accent">Placeholder</Tag>
      <p className="mt-2">
        Online giving opens soon. The donation form appears here once the Society&rsquo;s Zeffy
        donation form is ready.
      </p>
    </div>
  );
}

/** The concept's example impact copy, marked as a placeholder: the Society writes the real one. */
function ImpactPlaceholder() {
  return (
    <div className="mt-4 max-w-prose rounded-card border-2 border-dashed border-line-strong p-5">
      <Tag tone="accent">Placeholder</Tag>
      <p className="mt-2">Example words, until the Society writes its own:</p>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>
          <strong className="font-semibold">$25</strong> buys a harmonica for a student in Blues in
          the Schools
        </li>
        <li>
          <strong className="font-semibold">$100</strong> covers a month of free community jams
        </li>
        <li>
          <strong className="font-semibold">$500</strong> funds a youth scholarship to a blues camp
        </li>
      </ul>
      <p className="mt-3 text-small text-muted">
        A line on the Society&rsquo;s nonprofit status, and whether gifts are tax-deductible, goes
        here.
      </p>
    </div>
  );
}
