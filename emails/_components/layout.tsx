import type { ReactNode } from "react";
import {
  Body,
  Column,
  Container,
  Head,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "react-email";
import { siteLink } from "../_lib/format";
import { colors, fonts } from "../_lib/theme";

/**
 * The Society's logo as the emails show it (decision 0014): the site header's white logo with the
 * header's navy (`primaryDark`) filled in behind it. Some email apps invert colors in dark mode,
 * dark backgrounds included (Gmail on iPhone, for one), and a transparent white logo would vanish
 * on the lightened header; with its own navy the logo always shows. Emails load it from the site,
 * and emails already sent keep loading it from there, so the file must never move. `width` and
 * `height` are the file's size in pixels.
 */
export const EMAIL_LOGO = {
  path: "/email/obs-logo.png",
  width: 234,
  height: 192,
  alt: "Ozark Blues Society of Northwest Arkansas",
} as const;

/** The logo's height in the header, in pixels: the site header's on a phone. */
export const EMAIL_LOGO_HEIGHT = 56;

export type EmailLayoutProps = {
  /** The subject line. It's also the document's title. */
  title: string;
  /** The line that inboxes show after the subject (keep it under about 90 characters). */
  preview: string;
  /** The site's address, such as https://example.org. Links in an email must be absolute. */
  siteUrl: string;
  children: ReactNode;
} & (
  | {
      /** Why the recipient got this email, for the footer of the site's own emails. */
      reason: string;
      /**
       * Who a reply reaches, for an email that passes on someone's message with their address as
       * its Reply-To (a message to a classifieds poster). Without it, the footer says replies
       * aren't read: the site's own emails come from a no-reply address.
       */
      repliesGoTo?: string;
      footer?: never;
    }
  | {
      /** A footer of the template's own instead, such as the newsletter's. */
      footer: ReactNode;
      reason?: never;
      repliesGoTo?: never;
    }
);

/**
 * The frame every Society email shares: a header with the logo, a card that holds the template's
 * content, and a footer. React Email lays it out with tables, which every email client supports.
 * It's 600px wide at most and narrows to fit a phone.
 */
export function EmailLayout({
  title,
  preview,
  reason,
  repliesGoTo,
  footer,
  siteUrl,
  children,
}: EmailLayoutProps) {
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <title>{title}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* Light only, like the site: the color pairs are checked for contrast on light. */}
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light only" />
      </Head>
      <Body
        style={{
          margin: 0,
          padding: "24px 12px",
          backgroundColor: colors.canvas,
          color: colors.ink,
          fontFamily: fonts.sans,
        }}
      >
        {/* The title tag above holds the subject, so Preview mustn't add one of its own. */}
        <Preview useTitleTag={false}>{preview}</Preview>
        <Container style={{ maxWidth: "600px" }}>
          <Header siteUrl={siteUrl} />
          <Section
            style={{
              padding: "32px 28px",
              backgroundColor: colors.surface,
              border: `1px solid ${colors.line}`,
              borderTop: "none",
              borderRadius: "0 0 10px 10px",
              wordBreak: "break-word",
            }}
          >
            {children}
          </Section>
          {footer ?? <Footer reason={reason ?? ""} repliesGoTo={repliesGoTo} siteUrl={siteUrl} />}
        </Container>
      </Body>
    </Html>
  );
}

/**
 * The header: the Society's logo, linking to the site, and its name beside it in text. Many email
 * apps hold back images until the reader allows them, and the alt text doesn't fit in the logo's
 * small box, so the name in text keeps the header readable. Screen readers get the name once, from
 * the alt text. The plain-text version leaves the header out.
 */
function Header({ siteUrl }: { siteUrl: string }) {
  const width = Math.round((EMAIL_LOGO_HEIGHT * EMAIL_LOGO.width) / EMAIL_LOGO.height);
  return (
    <Section
      style={{
        padding: "16px 28px",
        backgroundColor: colors.primaryDark,
        borderRadius: "10px 10px 0 0",
      }}
      data-skip-in-text
    >
      <Row>
        <Column style={{ width: `${width}px`, verticalAlign: "middle" }}>
          <Link href={siteLink(siteUrl, "/")} style={{ color: colors.white }}>
            {/* An email app that shows the alt text in place of the image uses these styles. */}
            <Img
              src={siteLink(siteUrl, EMAIL_LOGO.path)}
              alt={EMAIL_LOGO.alt}
              width={width}
              height={EMAIL_LOGO_HEIGHT}
              style={{ color: colors.white, fontFamily: fonts.sans, fontSize: "11px" }}
            />
          </Link>
        </Column>
        <Column
          aria-hidden="true"
          style={{
            paddingLeft: "14px",
            verticalAlign: "middle",
            color: colors.white,
            fontFamily: fonts.serif,
            fontSize: "22px",
            lineHeight: "1.2",
          }}
        >
          Ozark Blues Society
        </Column>
      </Row>
    </Section>
  );
}

/** Text in a footer, under the card. */
export const footerText = {
  margin: "0 0 12px",
  fontSize: "13px",
  lineHeight: "1.5",
  color: colors.muted,
} as const;

/** A link in a footer. */
export const footerLink = { color: colors.primaryLight, textDecoration: "underline" } as const;

/** A footer's frame, under the card. */
export const footerSection = { padding: "24px 28px 0" } as const;

/**
 * Transactional email comes from a no-reply address (decision 0005), so the footer says where to
 * write instead. An email that passes on someone's message says that replies reach them instead.
 */
function Footer({
  reason,
  repliesGoTo,
  siteUrl,
}: {
  reason: string;
  repliesGoTo?: string;
  siteUrl: string;
}) {
  return (
    <Section style={footerSection}>
      <Text style={footerText}>{reason}</Text>
      <Text style={footerText}>
        {repliesGoTo
          ? `Replying to this email writes to ${repliesGoTo}, not to the Society.`
          : "Replies to this email aren't read."}{" "}
        To reach the Society, use the{" "}
        <Link href={siteLink(siteUrl, "/contact")} style={footerLink}>
          contact page
        </Link>{" "}
        on our website.
      </Text>
      <Text style={{ ...footerText, margin: 0 }}>
        Ozark Blues Society · A community nonprofit ·{" "}
        <Link href={siteLink(siteUrl, "/")} style={footerLink}>
          {new URL(siteUrl).host}
        </Link>
      </Text>
    </Section>
  );
}
