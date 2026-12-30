import { EmailLayout } from "./_components/layout";
import {
  RENEWAL_NOTICE_REASON,
  RenewalNoticeDetails,
  type RenewalReminderProps,
} from "./_components/renewal";
import { Eyebrow, Paragraph, SignOff, Title } from "./_components/ui";
import { formatDate, levelName } from "./_lib/format";
import { firstNameOf } from "./_lib/template";

export type RenewalNoticeEmailProps = RenewalReminderProps;

/**
 * The first renewal notice, 30 days before a membership on yearly auto-renew renews by itself. The
 * daily email job (backlog E-2) sends it to members on auto-renew in place of renewal-reminder.tsx
 * (board decisions §4: the reminders go out 30 and 7 days before, to every member; decision 0007).
 * It says the membership renews by itself and how to manage it on Zeffy, and never asks the member
 * to pay or to renew. The last notice, 7 days before, is renewal-last-notice.tsx.
 */
export default function RenewalNoticeEmail(props: RenewalNoticeEmailProps) {
  const { siteUrl, level, expiresAt } = props;
  const firstName = firstNameOf(props.firstName);
  const date = formatDate(expiresAt);

  return (
    <EmailLayout
      title={RenewalNoticeEmail.subject(props)}
      preview={`Your ${levelName(level)} membership renews by itself on ${date}. There's nothing you need to do.`}
      reason={RENEWAL_NOTICE_REASON}
      siteUrl={siteUrl}
    >
      <Eyebrow>Renewal notice</Eyebrow>
      <Title>
        {firstName ? `Your renewal is coming up, ${firstName}` : "Your renewal is coming up"}
      </Title>
      <Paragraph>
        Thank you for being a member of the Ozark Blues Society! Your membership is on yearly
        auto-renew, so it renews by itself on {date}. Your benefits, including members-only events
        and pages, carry on without a break, and there&apos;s nothing you need to do.
      </Paragraph>
      <RenewalNoticeDetails level={level} expiresAt={expiresAt} />
      <SignOff>Thanks for keeping the blues alive,</SignOff>
    </EmailLayout>
  );
}

RenewalNoticeEmail.subject = ({ expiresAt }: Pick<RenewalReminderProps, "expiresAt">) =>
  `Your Ozark Blues Society membership renews on ${formatDate(expiresAt)}`;

/** Sample props for the preview server and the tests. Synthetic: not a real member. */
RenewalNoticeEmail.PreviewProps = {
  siteUrl: "http://localhost:3000",
  firstName: "Jordan",
  level: "artist",
  expiresAt: "2026-12-26T18:00:00Z",
} satisfies RenewalNoticeEmailProps;
