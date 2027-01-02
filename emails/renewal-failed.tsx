import { JOIN_PATH } from "../lib/site/navigation";
import { ZEFFY_MANAGE_PAYMENT_URL } from "../lib/zeffy/manage-payment";
import { EmailLayout } from "./_components/layout";
import { LAPSED_NOTE_REASON } from "./_components/renewal";
import {
  Details,
  Eyebrow,
  Paragraph,
  PrimaryButton,
  SignOff,
  TextLink,
  Title,
} from "./_components/ui";
import { formatDate, levelName, siteLink } from "./_lib/format";
import { firstNameOf } from "./_lib/template";
import type { MembershipLapsedEmailProps } from "./membership-lapsed";

export type RenewalFailedEmailProps = MembershipLapsedEmailProps;

/**
 * The lapsed note for a member on yearly auto-renew: their membership ended because Zeffy couldn't
 * take the renewal payment (decision 0021). The daily email job (backlog E-2) sends it, once, 14 days
 * after the membership ended, in place of membership-lapsed.tsx.
 *
 * Zeffy tries a failed renewal again for a while before it cancels it. A membership bought on the
 * website meanwhile would be a second one: if a later try then succeeds, the member pays twice. So
 * the button goes to Zeffy, to update the card, and the line under it sends only members whose
 * renewal Zeffy has cancelled to the website. Like the other note, it carries no offers (decision
 * 0013).
 */
export default function RenewalFailedEmail(props: RenewalFailedEmailProps) {
  const { siteUrl, level, expiresAt } = props;
  const firstName = firstNameOf(props.firstName);
  const date = formatDate(expiresAt);

  return (
    <EmailLayout
      title={RenewalFailedEmail.subject()}
      preview="Zeffy couldn't take your renewal payment. Update your card, and Zeffy tries again."
      reason={LAPSED_NOTE_REASON}
      siteUrl={siteUrl}
    >
      <Eyebrow>Membership ended</Eyebrow>
      <Title>
        {firstName ? `${firstName}, your membership has ended` : "Your membership has ended"}
      </Title>
      <Paragraph>
        Your Ozark Blues Society membership ended on {date}, so members-only events and pages are no
        longer open to you. It was set to renew by itself, but Zeffy, the service that takes our
        payments, couldn&apos;t take the renewal payment.
      </Paragraph>
      <Details
        rows={[
          { label: "Membership", value: levelName(level) },
          { label: "Ended on", value: date },
        ]}
      />
      <Paragraph>
        To renew it, sign in to Zeffy with the email address you paid with and update your card.
        Zeffy then tries the payment again, and your member benefits start again as soon as it goes
        through.
      </Paragraph>
      <PrimaryButton href={ZEFFY_MANAGE_PAYMENT_URL}>Update your card on Zeffy</PrimaryButton>
      <Paragraph>
        If Zeffy has already cancelled the renewal,{" "}
        <TextLink href={siteLink(siteUrl, JOIN_PATH)}>renew on our website</TextLink> instead.
      </Paragraph>
      <SignOff>We hope to see you at a show soon,</SignOff>
    </EmailLayout>
  );
}

RenewalFailedEmail.subject = () => "Your Ozark Blues Society membership didn't renew";

/** Sample props for the preview server and the tests. Synthetic: not a real member. */
RenewalFailedEmail.PreviewProps = {
  siteUrl: "http://localhost:3000",
  firstName: "Jordan",
  level: "artist",
  expiresAt: "2026-11-12T18:00:00Z",
} satisfies RenewalFailedEmailProps;
