import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { MyMembership } from "@/lib/account/my-account";
import {
  formatMembershipDate,
  levelTitle,
  membershipStanding,
  type MembershipStanding,
} from "@/lib/members/membership";
import { JOIN_PATH, SIGN_IN_PATH } from "@/lib/site/navigation";
import { RememberMembership } from "./remember-membership";

/** The sign-in page, coming back to the Join page afterwards. */
export const SIGN_IN_THEN_JOIN = `${SIGN_IN_PATH}?next=${encodeURIComponent(JOIN_PATH)}`;

// Zeffy can't tell the site who paid, so the payment webhook (M-5) matches each payment to a member
// by the email address given on Zeffy's form (decision 0007). These boxes at the top of the Join
// page (backlog M-4) say so before anyone pays.

/** For visitors: sign in first, and pay with the same email. */
export function SignInFirst() {
  return (
    <Card as="section" aria-labelledby="sign-in-first-heading" className="p-5.5">
      <h2 id="sign-in-first-heading" className="text-h3">
        Sign in first
      </h2>
      <p className="mt-2">
        Pay with the same email you sign in with. That&rsquo;s how your payment reaches your
        membership. Already a member, or were you one before? Sign in, then choose your level below.
      </p>
      <p className="mt-4">
        <ButtonLink href={SIGN_IN_THEN_JOIN} variant="dark" size="sm">
          Sign in
        </ButtonLink>
      </p>
      <p className="mt-4 text-sm text-muted">
        New to the Society? You don&rsquo;t need an account yet. Pay with the email address
        you&rsquo;d like to sign in with, and we&rsquo;ll email you a link to sign in once your
        payment comes through.
      </p>
    </Card>
  );
}

/** For signed-in members: the address to pay with, and where their membership stands. */
export function SignedInNote({ membership }: { membership: MyMembership }) {
  const standing = membershipStanding(membership, new Date());
  return (
    <Card as="section" aria-labelledby="signed-in-heading" className="p-5.5">
      <h2 id="signed-in-heading" className="text-h3">
        You&rsquo;re signed in
      </h2>
      <p className="mt-2 wrap-break-word">
        Pay with the same email you sign in with: <strong>{membership.email}</strong>.
      </p>
      <p className="mt-2">{standingLine(standing)}</p>
      <RememberMembership
        memberId={membership.memberId}
        status={{ level: membership.level, expiresAt: membership.expiresAt }}
      />
    </Card>
  );
}

function standingLine(standing: MembershipStanding): string {
  switch (standing.kind) {
    case "none":
      return "Choose a level below to join.";
    case "lapsed": {
      const level = standing.level ? `${levelTitle(standing.level)} ` : "";
      return `Your ${level}membership ended on ${formatMembershipDate(standing.expiresAt)}. Choose a level below to renew it.`;
    }
    case "active": {
      const level = levelTitle(standing.level);
      const date = formatMembershipDate(standing.expiresAt);
      if (standing.autoRenew) {
        return `Your ${level} membership renews by itself on ${date}, so there’s nothing to pay now.`;
      }
      return standing.endsSoon
        ? `Your ${level} membership ends on ${date}. Renew below to keep your member perks.`
        : `Your ${level} membership runs until ${date}.`;
    }
  }
}
