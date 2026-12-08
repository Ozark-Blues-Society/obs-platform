import { EmailLayout } from "./_components/layout";
import { Details, Eyebrow, Note, Paragraph, Quote, Title } from "./_components/ui";
import { siteLink, unlinkText } from "./_lib/format";

export interface VolunteerSignupEmailProps {
  /** The site's address, such as https://example.org. */
  siteUrl: string;
  /** The page whose form they used, such as /about-and-volunteer. */
  pagePath: string;
  /** The name they gave. */
  name: string;
  /** The address they gave, which the email's Reply-To holds. Nobody has checked it. */
  email: string;
  /** The ways to help they ticked, as the form offered them. */
  helpWith: readonly string[];
  /** Anything else they wrote, with plain line breaks, or "" for nothing. */
  note: string;
}

/**
 * Passes a volunteer sign-up from the website's form on to the volunteer coordinator (backlog P-5;
 * lib/volunteer/signup.ts sends it to the address in Site settings). Replying answers the
 * volunteer: the email's Reply-To is the address they gave. Anyone can use the form, so the email
 * says the address is unchecked, and what they typed shows links as plain text.
 */
export default function VolunteerSignupEmail(props: VolunteerSignupEmailProps) {
  const { siteUrl, pagePath, helpWith } = props;
  const name = unlinkText(props.name);
  const email = unlinkText(props.email);
  const note = props.note.trim();

  return (
    <EmailLayout
      title={VolunteerSignupEmail.subject(props)}
      preview={`${name} signed up to volunteer on the Society's website.`}
      reason={`You're getting this email because Site settings on the Ozark Blues Society website name this address as the volunteer coordinator's. Each sign-up from the volunteer form on ${siteLink(siteUrl, pagePath)} comes here.`}
      repliesGoTo={email}
      siteUrl={siteUrl}
    >
      <Eyebrow>Volunteers</Eyebrow>
      <Title>A new volunteer sign-up</Title>
      <Paragraph>{name} signed up to volunteer through the Society&apos;s website.</Paragraph>
      <Details
        rows={[
          { label: "Name", value: name },
          { label: "Email", value: email },
          {
            label: "Can help with",
            value: helpWith.length > 0 ? unlinkText(helpWith.join(", ")) : "Nothing ticked",
          },
        ]}
      />
      {note && (
        <>
          <Paragraph>They added:</Paragraph>
          <Quote text={unlinkText(note)} />
        </>
      )}
      <Paragraph>
        To get in touch, reply to this email: your reply goes to the address they gave.
      </Paragraph>
      <Note>
        Anyone can use the form. We haven&apos;t checked that this address belongs to {name}, and we
        show links in what they wrote as plain text. The website keeps no copy of the sign-up: this
        email is the only one.
      </Note>
    </EmailLayout>
  );
}

/** The name on one line, whatever was typed. */
VolunteerSignupEmail.subject = (props: Pick<VolunteerSignupEmailProps, "name">) =>
  `Volunteer sign-up: ${props.name.replace(/\s+/g, " ").trim()}`;

/** Sample props for the preview server and the tests. Synthetic: not a real person. */
VolunteerSignupEmail.PreviewProps = {
  siteUrl: "http://localhost:3000",
  pagePath: "/about-and-volunteer",
  name: "Jordan Ellis",
  email: "jordan.ellis@example.com",
  helpWith: ["Door / merch table at shows", "Festival setup & teardown"],
  note: "I'm free most Thursday nights, and I have a pickup truck for festival loads.",
} satisfies VolunteerSignupEmailProps;
