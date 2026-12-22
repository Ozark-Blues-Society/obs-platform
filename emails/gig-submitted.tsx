import { eventDateParts, formatSocietyLongDate } from "../lib/society-time";
import { EmailLayout } from "./_components/layout";
import { Details, Eyebrow, Note, Paragraph, PrimaryButton, Title } from "./_components/ui";
import { unlinkText } from "./_lib/format";
import { firstNameOf } from "./_lib/template";

export interface GigSubmittedEmailProps {
  /** The site's address, such as https://example.org. */
  siteUrl: string;
  /** The editor's profiles.first_name. Null when they didn't give one. */
  firstName: string | null;
  /** The gig's title, as the member wrote it. */
  gigTitle: string;
  /** When the gig starts (ISO 8601). */
  start: string;
  /** The venue's name: one from the Studio's list, or the one the member entered. */
  venueName: string;
  /** Whether the member entered the venue, which is then a draft to check and publish first. */
  newVenue: boolean;
  /** The member's name, as their profile had it. */
  memberName: string;
  /**
   * Whether the venue's director sent it (decision 0030). They can send a month of shows in one
   * sitting, which editors get one email about.
   */
  fromDirector: boolean;
  /** The gig in the Content Studio's Member submissions list: an address on the site. */
  reviewUrl: string;
}

/** The email's words, for a member's gig and for an event a venue's director sent. */
const GIG = {
  eyebrow: "Member gigs",
  label: "Gig",
  waiting: "A gig is waiting",
  one: "a gig",
  it: "the gig",
  someone: "a member",
  them: "the member",
};
const EVENT: typeof GIG = {
  eyebrow: "Venue events",
  label: "Event",
  waiting: "An event is waiting",
  one: "an event",
  it: "the event",
  someone: "a venue's director",
  them: "the director",
};

/**
 * Tells an editor that a member sent a gig for the events calendar, or a venue's director an event
 * at their venue, which waits as a draft in the Content Studio (decisions 0003 and 0030; backlog N-2
 * sends it to everyone with the Editor role).
 */
export default function GigSubmittedEmail(props: GigSubmittedEmailProps) {
  const { siteUrl, start, newVenue, fromDirector, reviewUrl } = props;
  const words = fromDirector ? EVENT : GIG;
  const firstName = firstNameOf(props.firstName);
  // The member typed these, so an address in them stays text an email client won't make a link.
  const gigTitle = unlinkText(props.gigTitle);
  const venueName = unlinkText(props.venueName);
  const memberName = unlinkText(props.memberName);
  const sender = fromDirector ? `${memberName}, the director of ${venueName},` : memberName;

  return (
    <EmailLayout
      title={GigSubmittedEmail.subject(props)}
      preview={`${sender} sent "${gigTitle}" for the events calendar.`}
      reason={`You're getting this email because you're an editor of the Ozark Blues Society website, and ${words.someone} sent ${words.one} for the events calendar.`}
      siteUrl={siteUrl}
    >
      <Eyebrow>{words.eyebrow}</Eyebrow>
      <Title>
        {firstName ? `${words.waiting} for you, ${firstName}` : `${words.waiting} for an editor`}
      </Title>
      <Paragraph>
        {sender} sent {words.one} from My Account. It&apos;s a draft in the Content Studio, under
        Member submissions, until an editor publishes it or declines it. Nothing shows on the
        website before that.
      </Paragraph>
      {fromDirector && (
        <Paragraph>
          They may be sending more. You won&apos;t get another email about their events at this
          venue until every one that&apos;s waiting has been published or declined, so look through
          the whole list.
        </Paragraph>
      )}
      <Details
        rows={[
          { label: words.label, value: gigTitle },
          {
            label: "When",
            value: `${formatSocietyLongDate(start)}, ${eventDateParts(start).time}`,
          },
          { label: "Venue", value: newVenue ? `${venueName} (new: publish it first)` : venueName },
          {
            label: "Sent by",
            value: fromDirector ? `${memberName}, the venue's director` : memberName,
          },
        ]}
      />
      <PrimaryButton href={reviewUrl}>Review it in the Studio</PrimaryButton>
      <Note>
        Every editor gets this email. Once one of you publishes {words.it} or declines it, it leaves
        Member submissions, and {words.them} sees which in My Account.
      </Note>
    </EmailLayout>
  );
}

GigSubmittedEmail.subject = (props: GigSubmittedEmailProps) =>
  `${(props.fromDirector ? EVENT : GIG).waiting} for an editor: ${props.gigTitle}`;

/** Sample props for the preview server and the tests. Synthetic: not a real member or gig. */
GigSubmittedEmail.PreviewProps = {
  siteUrl: "http://localhost:3000",
  firstName: "Morgan",
  gigTitle: "Delta Night: Mavis Crane Band",
  start: "2027-01-30T02:00:00Z",
  venueName: "Old Mill Music Hall",
  newVenue: false,
  memberName: "Sam Rivers",
  fromDirector: false,
  reviewUrl: "http://localhost:3000/studio/structure/memberSubmissions;sample-gig",
} satisfies GigSubmittedEmailProps;
