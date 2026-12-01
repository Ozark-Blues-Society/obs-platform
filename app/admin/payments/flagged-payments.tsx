"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, SelectField, SuccessBox } from "@/components/ui/form-fields";
import { Tag, type TagTone } from "@/components/ui/tag";
import { levelTitle } from "@/lib/members/membership";
import { formatSocietyDate } from "@/lib/society-time";
import type { ReviewReason } from "@/lib/zeffy/payments";
import {
  REASON_LABELS,
  ZEFFY_SIGN_IN_URL,
  flaggedOn,
  suggestedLevel,
  type FlaggedPayment,
  type LevelMapping,
  type ReviewState,
} from "@/lib/zeffy/review-state";
import { MEMBERSHIP_LEVELS } from "@/sanity/schemas/options";

// The Server Function arrives as a prop (from page.tsx), so the list can be tested on its own.
type ReviewAction = (state: ReviewState, formData: FormData) => Promise<ReviewState>;

const TONES: Record<ReviewReason, TagTone> = {
  unmapped_rate: "accent",
  unmatched: "accent",
  refunded: "danger",
  dispute_lost: "danger",
  deleted: "muted",
};

/**
 * The flagged payments, oldest flag first, each with what can be done about it. Every card's form
 * shares one action state, so the outcome stays on screen after the list refreshes, even when the
 * payment has left it; focus moves to the list's heading, above the outcome.
 */
export function FlaggedPayments({
  payments,
  mappings,
  action,
}: {
  payments: FlaggedPayment[];
  /**
   * The level mapping, for an administrator, who adds an unmapped rate from its card; null for a
   * membership manager, who can't read it.
   */
  mappings: LevelMapping[] | null;
  action: ReviewAction;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (state.status === "done") headingRef.current?.focus();
  }, [state]);
  // A refusal can take the payment off the list too (someone else closed its flag): the refreshed
  // list arrives without its buttons, so focus falls to the page. It goes to the heading then.
  useEffect(() => {
    if (state.status === "error" && document.activeElement === document.body) {
      headingRef.current?.focus();
    }
  }, [state, payments]);

  return (
    <section aria-labelledby="waiting-for-review" className="mt-10">
      <h2 id="waiting-for-review" ref={headingRef} tabIndex={-1}>
        Waiting for review ({payments.length})
      </h2>
      {/* Always in the page, so screen readers announce the message when it appears. Messages are
          hidden while a form sends again, so a repeated one is announced again. They can name an
          email address, which wraps on a phone. */}
      <div role="status">
        {!pending && state.status === "done" && (
          <SuccessBox className="mt-4 wrap-break-word">{state.message}</SuccessBox>
        )}
      </div>
      {!pending && state.status === "error" && (
        <FormError className="mt-4 wrap-break-word">{state.message}</FormError>
      )}
      {payments.length === 0 ? (
        <p className="mt-4">
          Nothing is waiting for review. Payments the website can&rsquo;t apply by itself appear
          here.
        </p>
      ) : (
        <>
          <p className="mt-2 text-small text-muted">Oldest first.</p>
          <ol className="mt-4 space-y-4">
            {payments.map((payment) => (
              <PaymentCard
                key={`${payment.id} ${payment.flaggedAt}`}
                payment={payment}
                mappings={mappings}
                formAction={formAction}
                pending={pending}
              />
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

function PaymentCard({
  payment,
  mappings,
  formAction,
  pending,
}: {
  payment: FlaggedPayment;
  mappings: LevelMapping[] | null;
  formAction: (formData: FormData) => void;
  pending: boolean;
}) {
  const titleId = `${useId()}-title`;
  const { buyer, rate, member } = payment;
  const unmapped = payment.reason === "unmapped_rate";
  // An administrator may have mapped the rate since it was flagged (from another payment's card).
  const mappedLevel =
    rate &&
    mappings?.find((each) => each.campaignId === rate.campaignId && each.rateId === rate.rateId)
      ?.level;
  const mapsRate =
    unmapped && mappings !== null && !mappedLevel && rate !== null && payment.canProcessAgain;
  const rateName = rate?.title ? `the “${rate.title}” rate` : "this rate";

  return (
    <Card as="li" className="p-4 sm:p-5">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
        <Tag tone={TONES[payment.reason]}>{REASON_LABELS[payment.reason]}</Tag>
        <time dateTime={payment.flaggedAt}>{flaggedOn(payment.flaggedAt)}</time>
      </p>
      {/* Buyers type these: a long name wraps instead of widening the page. */}
      <h3 id={titleId} className="mt-2 text-xl wrap-break-word">
        {buyer.name ?? "A buyer with no name"} — {payment.amount}
      </h3>
      <p className="mt-2">{payment.detail}</p>
      <dl className="mt-3 grid gap-x-4 text-small sm:grid-cols-[auto_1fr] sm:gap-y-1">
        <dt className="font-semibold">Paid</dt>
        <dd>{formatSocietyDate(payment.paidAt)}</dd>
        <dt className="mt-2 font-semibold sm:mt-0">Buyer&rsquo;s email</dt>
        <dd className="break-all">{buyer.email ?? "None"}</dd>
        {rate && (
          <>
            <dt className="mt-2 font-semibold sm:mt-0">Rate</dt>
            <dd className="break-all">
              {rate.title ?? "No name"} <span className="text-muted">(rate id {rate.rateId})</span>
            </dd>
          </>
        )}
        <dt className="mt-2 font-semibold sm:mt-0">Member</dt>
        <dd className="break-all">
          {member ? `${member.name ?? "No name yet"} (${member.email})` : "None"}
        </dd>
        {payment.zeffyPaymentId && (
          <>
            <dt className="mt-2 font-semibold sm:mt-0">Zeffy payment id</dt>
            <dd className="break-all">{payment.zeffyPaymentId}</dd>
          </>
        )}
      </dl>
      <p className="mt-3 text-small">
        {payment.receiptUrl && (
          <>
            <a href={payment.receiptUrl}>The receipt in Zeffy</a>.{" "}
          </>
        )}
        To see the payment in Zeffy, <a href={ZEFFY_SIGN_IN_URL}>sign in to Zeffy</a> and find it
        under Payments by the buyer&rsquo;s name or email.
      </p>
      <form action={formAction} className="mt-4">
        <input type="hidden" name="paymentId" value={payment.id} />
        <input type="hidden" name="flaggedAt" value={payment.flaggedAt} />
        {mapsRate && (
          <div className="mb-4 max-w-sm">
            <SelectField
              label={`Level for ${rateName}`}
              name="level"
              defaultValue={suggestedLevel(rate.title) ?? ""}
              hint="Adds the rate to the level mapping, then applies this payment."
            >
              <option value="">Choose a level</option>
              {MEMBERSHIP_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.title}
                </option>
              ))}
            </SelectField>
            <Button
              type="submit"
              name="intent"
              value="map"
              variant="dark"
              size="sm"
              pending={pending}
              aria-describedby={titleId}
              className="mt-2"
            >
              Add the rate and apply the payment
            </Button>
          </div>
        )}
        {unmapped && mappings === null && (
          <p className="mb-3 text-small text-muted">
            An administrator adds {rateName} to the level mapping first. Then select Process again.
          </p>
        )}
        {unmapped && mappedLevel && (
          <p className="mb-3 text-small text-muted">
            {rate?.title ? `The “${rate.title}” rate` : "Its rate"} is in the level mapping now, as{" "}
            {levelTitle(mappedLevel)}. Select Process again to apply the payment.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {payment.canProcessAgain && !mapsRate && (
            <Button
              type="submit"
              name="intent"
              value="process"
              variant="dark"
              size="sm"
              pending={pending}
              aria-describedby={titleId}
            >
              {/* The buyer paid with the member's former address: the button credits that member. */}
              {payment.appliesToMember ? "Apply to this member" : "Process again"}
            </Button>
          )}
          <Button
            type="submit"
            name="intent"
            value="resolve"
            variant="approve"
            size="sm"
            pending={pending}
            aria-describedby={titleId}
          >
            Mark resolved
          </Button>
          <Button
            type="submit"
            name="intent"
            value="dismiss"
            variant="ghost"
            size="sm"
            pending={pending}
            aria-describedby={titleId}
          >
            Dismiss
          </Button>
        </div>
      </form>
    </Card>
  );
}
