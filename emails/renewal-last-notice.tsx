import { EmailLayout } from "./_components/layout";
import {
  RENEWAL_NOTICE_REASON,
  RenewalNoticeDetails,
  type RenewalReminderProps,
} from "./_components/renewal";
import { Eyebrow, Paragraph, SignOff, Title } from "./_components/ui";
import { formatDate, levelName } from "./_lib/format";
import { firstNameOf } from "./_lib/template";

export type RenewalLastNoticeEmailProps = RenewalReminderProps;

/**
 * The last renewal notice, 7 days before a membership on yearly auto-renew renews by itself. The
 * daily email job (backlog E-2) sends it to members on auto-renew in place of
 * renewal-last-reminder.tsx (board decisions §4; decision 0007). Like the first notice,
 * renewal-notice.tsx, it never asks the member to pay or to renew: it's their last chance to update
 * their card or turn auto-renew off on Zeffy before the renewal.
 */
export default function RenewalLastNoticeEmail(props: RenewalLastNoticeEmailProps) {
  const { siteUrl, level, expiresAt } = props;
  const firstName = firstNameOf(props.firstName);
  const date = formatDate(expiresAt);

  return (
    <EmailLayout
      title={RenewalLastNoticeEmail.subject(props)}
      preview={`Your ${levelName(level)} membership renews by itself on ${date}. There's nothing you need to do.`}
      reason={RENEWAL_NOTICE_REASON}
      siteUrl={siteUrl}
    >
      <Eyebrow>Renewal notice</Eyebrow>
      <Title>
        {firstName ? `Your membership renews soon, ${firstName}` : "Your membership renews soon"}
      </Title>
      <Paragraph>
        Your Ozark Blues Society membership renews by itself on {date}, and this is our last notice
        before then. There&apos;s nothing you need to do: your benefits carry on without a break.
      </Paragraph>
      <RenewalNoticeDetails level={level} expiresAt={expiresAt} />
      <SignOff>Thanks for keeping the blues alive,</SignOff>
    </EmailLayout>
  );
}

RenewalLastNoticeEmail.subject = ({ expiresAt }: Pick<RenewalReminderProps, "expiresAt">) =>
  `Reminder: your membership renews on ${formatDate(expiresAt)}`;

/** Sample props for the preview server and the tests. Synthetic: not a real member. */
RenewalLastNoticeEmail.PreviewProps = {
  siteUrl: "http://localhost:3000",
  firstName: "Jordan",
  level: "artist",
  expiresAt: "2026-12-03T18:00:00Z",
} satisfies RenewalLastNoticeEmailProps;
