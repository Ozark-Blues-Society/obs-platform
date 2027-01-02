// What the renewal emails share: the reminders (30 and 7 days before a membership ends) and the
// lapsed note (14 days after), and what members on yearly auto-renew get instead: two notices
// (decision 0007) and a lapsed note of their own (decision 0021). Members renew the way they join: on
// the Join page, signed in (backlog M-4). Members on auto-renew have nothing to do unless the renewal
// payment fails: Zeffy renews the membership, and they update their card or turn auto-renew off on
// Zeffy (backlog M-6).
import { JOIN_PATH } from "../../lib/site/navigation";
import { ZEFFY_MANAGE_PAYMENT_URL } from "../../lib/zeffy/manage-payment";
import { formatDate, levelName, siteLink, type MembershipLevel } from "../_lib/format";
import { Details, Note, Paragraph, PrimaryButton, TextLink } from "./ui";

export interface RenewalReminderProps {
  /** The site's address, such as https://example.org. */
  siteUrl: string;
  /** profiles.first_name. Null when the member didn't give one. */
  firstName: string | null;
  level: MembershipLevel;
  /** profiles.expires_at (ISO 8601): when the membership ends, or renews by itself. */
  expiresAt: string;
}

/**
 * The footer's reason for both reminders. They go only to members who aren't on yearly auto-renew;
 * those who are get the renewal notices instead (docs/spec/architecture.md, "Scheduled jobs").
 */
export const RENEWAL_REMINDER_REASON =
  "You're getting this email because your Ozark Blues Society membership ends soon and isn't set to renew automatically.";

/** The footer's reason for both notices to members on yearly auto-renew. */
export const RENEWAL_NOTICE_REASON =
  "You're getting this email because your Ozark Blues Society membership is set to renew automatically. We let you know 30 days and 7 days before it renews.";

/** The footer's reason for the lapsed note, in both versions: a member gets one of them, once. */
export const LAPSED_NOTE_REASON =
  "You're getting this email because your Ozark Blues Society membership has ended. We send this note once, two weeks after a membership ends.";

/**
 * The rest of a reminder after its opening paragraph: the membership, what becomes of an Artist's
 * listing in the Artist Directory (decision 0041), how to renew, the button.
 */
export function RenewalReminderDetails({
  siteUrl,
  level,
  expiresAt,
}: Pick<RenewalReminderProps, "siteUrl" | "level" | "expiresAt">) {
  return (
    <>
      <Details
        rows={[
          { label: "Membership", value: levelName(level) },
          { label: "Member until", value: formatDate(expiresAt) },
        ]}
      />
      {level === "artist" && (
        <Paragraph>
          If you have a listing in our Artist Directory, it&apos;s removed when your membership
          ends. It comes back when you renew as an Artist member.
        </Paragraph>
      )}
      <Paragraph>
        Renewing takes a few minutes online. Pay for another year, or choose yearly auto-renew so
        you don&apos;t have to remember next time.
      </Paragraph>
      <RenewButton siteUrl={siteUrl} />
    </>
  );
}

/**
 * The rest of a notice to a member on yearly auto-renew after its opening paragraph: the
 * membership and its renewal date (My Account's "Renewal date"), who renews it, and My Account's
 * "Manage payment or auto-renew" link to Zeffy. Nothing asks the member to pay or to renew.
 */
export function RenewalNoticeDetails({
  level,
  expiresAt,
}: Pick<RenewalReminderProps, "level" | "expiresAt">) {
  return (
    <>
      <Details
        rows={[
          { label: "Membership", value: levelName(level) },
          { label: "Renewal date", value: formatDate(expiresAt) },
        ]}
      />
      <Paragraph>
        Zeffy, the service that takes our payments, renews it for you. To update your card or turn
        off auto-renew, sign in to Zeffy with the email address you paid with.
      </Paragraph>
      <Paragraph>
        <TextLink href={ZEFFY_MANAGE_PAYMENT_URL}>Manage payment or auto-renew on Zeffy</TextLink>
      </Paragraph>
    </>
  );
}

/** The button to the Join page, where members renew, and how to sign in there. */
export function RenewButton({ siteUrl }: { siteUrl: string }) {
  return (
    <>
      <PrimaryButton href={siteLink(siteUrl, JOIN_PATH)}>Renew your membership</PrimaryButton>
      <Note>
        If the site asks you to sign in, enter the address this email was sent to, and we&apos;ll
        email you a sign-in link.
      </Note>
    </>
  );
}
