import type { ReactNode } from "react";
import { ButtonLink, buttonClasses, type ButtonVariant } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tag, type TagTone } from "@/components/ui/tag";
import {
  formatMembershipDate,
  joinedYear,
  levelTitle,
  managedOnZeffy,
  PAYMENT_IN_REVIEW,
  paymentDue,
  statusLabel,
  type MembershipStanding,
} from "@/lib/members/membership";
import { JOIN_PATH } from "@/lib/site/navigation";
import { ZEFFY_MANAGE_PAYMENT_URL } from "@/lib/zeffy/manage-payment";

/**
 * The member's own membership on My Account (backlog M-8): level, status, renewal date and
 * auto-renew, and what to do when it's ending, has ended or hasn't started. Members who paid on Zeffy
 * manage their card and auto-renew there, through the "Manage payment or auto-renew" link (M-6);
 * the others are told how to get auto-renew. The link comes first for a member on auto-renew whose
 * membership has ended, because its renewal payment hasn't come through (decision 0021). Nobody is
 * asked to pay while a payment they made waits on the payment review list (op-0vy.75).
 */
export function MembershipCard({
  membership,
  joinedAt,
  paidOnline,
  paymentInReview = false,
}: {
  membership: MembershipStanding;
  /** profiles.joined_at. */
  joinedAt: string | null;
  /** Their latest membership payment was made online on Zeffy (getMyAccount's paidOnline). */
  paidOnline: boolean;
  /** A payment of theirs waits on the payment review list (getMyAccount's paymentInReview). */
  paymentInReview?: boolean;
}) {
  return (
    // A container: the facts in it (MembershipFacts) have a narrow layout for a narrow card.
    <Card as="section" aria-labelledby="membership-heading" className="p-5.5 @container">
      <p className="text-eyebrow text-accent-dark uppercase">Membership</p>
      <h2 id="membership-heading" className="mt-1.5 text-h3">
        {heading(membership)}
      </h2>
      <MembershipFacts
        membership={membership}
        joinedAt={joinedAt}
        paidOnline={paidOnline}
        paymentInReview={paymentInReview}
      />
    </Card>
  );
}

function heading(membership: MembershipStanding): string {
  switch (membership.kind) {
    case "none":
      return "Not a member yet";
    case "lapsed":
      return "Your membership has ended";
    case "active":
      return `${levelTitle(membership.level)} member`;
  }
}

/** The status tag's color: green while active, brass when it's time to renew, rust once ended. */
function statusTone(membership: Exclude<MembershipStanding, { kind: "none" }>): TagTone {
  if (membership.kind === "lapsed") return "danger";
  return membership.endsSoon ? "accent" : "success";
}

function MembershipFacts({
  membership,
  joinedAt,
  paidOnline,
  paymentInReview,
}: Parameters<typeof MembershipCard>[0]) {
  if (membership.kind === "none") {
    if (paymentInReview) {
      return (
        <p className="mt-3 text-sm">
          {PAYMENT_IN_REVIEW} Your membership will show here once that&rsquo;s done.
        </p>
      );
    }
    return (
      <>
        <p className="mt-3 text-sm">
          Join the Society for members-only events, member perks and the venue directory.
        </p>
        <NextStep href={JOIN_PATH}>Join the Society</NextStep>
      </>
    );
  }

  const date = formatMembershipDate(membership.expiresAt);
  const since = membership.kind === "active" ? joinedYear(joinedAt) : null;
  // Each label beside its value. When the card is narrower than 12rem (on a phone, from about one and
  // a half times the text size), each label goes above its value instead: side by side, the facts
  // were wider than the card at twice the text size, and in a wider font than Inter they pushed the
  // page sideways (op-3ad.15).
  const term = "font-semibold @max-[12rem]:mt-2 @max-[12rem]:first:mt-0";
  return (
    <>
      <dl className="mt-4 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-sm @max-[12rem]:grid-cols-1 @max-[12rem]:gap-y-0">
        {membership.level && (
          <>
            <dt className={term}>Level</dt>
            <dd>{levelTitle(membership.level)}</dd>
          </>
        )}
        <dt className={term}>Status</dt>
        <dd>
          <Tag tone={statusTone(membership)}>{statusLabel(membership)}</Tag>
        </dd>
        {membership.kind === "active" ? (
          <>
            <dt className={term}>Renewal date</dt>
            <dd>{date}</dd>
            <dt className={term}>Auto-renew</dt>
            <dd>{membership.autoRenew ? "On" : "Off"}</dd>
            {since && (
              <>
                <dt className={term}>Member since</dt>
                <dd>{since}</dd>
              </>
            )}
          </>
        ) : (
          <>
            <dt className={term}>Ended on</dt>
            <dd>{date}</dd>
          </>
        )}
      </dl>
      {paymentInReview && paymentDue(membership) ? (
        <>
          <p className="mt-4 text-sm">
            {PAYMENT_IN_REVIEW} Your new renewal date will show here once that&rsquo;s done.
          </p>
          {managedOnZeffy(membership, paidOnline) && <ManageOnZeffy />}
        </>
      ) : membership.kind === "lapsed" && membership.autoRenew ? (
        <RenewalNotPaid />
      ) : (
        <>
          {membership.kind === "lapsed" && (
            <>
              <p className="mt-4 text-sm">
                Renew to get your member perks and members-only events back.
              </p>
              <NextStep href={JOIN_PATH}>Renew your membership</NextStep>
            </>
          )}
          {membership.kind === "active" && membership.endsSoon && (
            <>
              <p className="mt-4 text-sm">Renew by {date} to keep your member perks.</p>
              <NextStep href={JOIN_PATH}>Renew now</NextStep>
            </>
          )}
          {managedOnZeffy(membership, paidOnline) ? (
            <ManageOnZeffy />
          ) : (
            membership.kind === "active" && (
              // Paid by check or cash, or imported: nothing to manage on Zeffy, and auto-renew comes
              // only with a payment made online.
              <p className="mt-4 text-sm">
                To have your membership renew by itself each year, renew online and leave auto-renew
                on.
              </p>
            )
          )}
        </>
      )}
    </>
  );
}

/**
 * For a member on auto-renew whose membership has ended (decision 0021). Zeffy tries a failed renewal
 * again for a while before it cancels it, and a membership bought on the website meanwhile would be a
 * second one, so the link to Zeffy comes before the Renew button. The card shows this from the moment
 * the membership ends, when Zeffy may not have tried the payment yet, so it doesn't say it failed.
 */
function RenewalNotPaid() {
  return (
    <>
      <p className="mt-4 text-sm">
        Your membership was set to renew by itself, but the renewal payment hasn&rsquo;t come
        through. Update your card on Zeffy, and Zeffy tries the payment again.
      </p>
      <ManageOnZeffy variant="dark" />
      <p className="mt-4 text-sm">
        If Zeffy has already cancelled the renewal, renew here instead.
      </p>
      <NextStep href={JOIN_PATH} variant="ghost">
        Renew your membership
      </NextStep>
    </>
  );
}

/**
 * The "Manage payment or auto-renew" link (backlog M-6): Zeffy keeps the card, the auto-renew and
 * the receipts of a membership paid there. The same tab, like the Join page's links to Zeffy: Back
 * returns here. `variant` is `dark` where it's the main thing to do.
 */
function ManageOnZeffy({ variant = "ghost" }: { variant?: ButtonVariant }) {
  return (
    <div className="mt-4">
      <a href={ZEFFY_MANAGE_PAYMENT_URL} className={buttonClasses({ variant, size: "sm" })}>
        Manage payment or auto-renew on Zeffy
      </a>
      <p className="mt-2 text-small text-muted">
        On Zeffy, the service that takes our payments, sign in with the email address you paid with.
      </p>
    </div>
  );
}

function NextStep({
  href,
  variant = "dark",
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  children: ReactNode;
}) {
  return (
    <p className="mt-4">
      <ButtonLink href={href} variant={variant} size="sm">
        {children}
      </ButtonLink>
    </p>
  );
}
