import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { LegalText } from "@/components/legal/legal-text";
import { SocietyEmail } from "@/components/legal/society-email";
import { AGE_RULE } from "@/lib/members/levels";
import { ACCOUNT_PATH, CONTACT_PATH, TERMS_PATH } from "@/lib/site/navigation";

export const metadata: Metadata = {
  title: "Privacy policy · Ozark Blues Society",
  description:
    "What the Ozark Blues Society's website collects, why, who helps run it, and the choices you have.",
};

// The privacy policy (backlog P-7), with the Society's answers (decisions 0029, 0033, 0034, 0041,
// 0043 and 0044; approving legal text is Parker's, docs/HUMAN_GATES.md). It describes what the site
// does today: when that changes (analytics, say, or a new form), change this too, and its "Last
// updated" date.
export default function PrivacyPage() {
  return (
    <>
      <PageHeader
        title="Privacy policy"
        intro="What this website collects, why, and the choices you have."
      />
      <LegalText>
        <p className="text-small text-muted">Last updated: December 30, 2026</p>
        <p>
          This policy explains what the Ozark Blues Society of Northwest Arkansas Inc. (&ldquo;the
          Society&rdquo;, &ldquo;we&rdquo;) collects through this website and the emails it sends,
          why, who helps us run it, and the choices you have.
        </p>

        <h2>What we collect</h2>
        <ul>
          <li>
            <strong>Your account and membership.</strong> Your name and email address, and your
            phone number if you add one. Your membership level, when your membership started and
            ends, whether it renews automatically, and a record of your payments. If you were a
            member before this website opened, we made your account from these details in the
            Society&rsquo;s old membership system. If you change the email address you sign in with,
            we keep a record of the change, so a payment made under your old address still reaches
            your membership. Your password is stored scrambled, so nobody can read it, us included.
          </li>
          <li>
            <strong>Payments.</strong> Zeffy, our payment service, takes payments for memberships,
            tickets and donations. Your card or bank account number goes to Zeffy, never to this
            website. Zeffy sends the website the details of each payment: who paid, with their email
            address and, where Zeffy has them, their phone number and postal address; how much, when
            and for what; the card&rsquo;s type and last four digits; and any answers given on
            Zeffy&rsquo;s form. The website keeps what Zeffy sends for 30 days, and keeps a record
            of each membership payment (who paid, how much, when and for which level) with the
            membership. Payments by check or cash are recorded by the Society&rsquo;s volunteers, in
            Zeffy too. If you give through PayPal instead, PayPal takes your gift under its own
            privacy policy and gives the Society your name, your email address and the amount. None
            of it reaches this website.
          </li>
          <li>
            <strong>Classifieds.</strong> Listings in Musicians Wanted / Available and Gear are
            public, and only members with an active membership see those in Member Connect. A
            listing shows its title, description, price, photos and category, your first name and
            last initial, and the date. If you ask to be contacted by phone, your phone number is
            shown with the listing. Your email address is never shown. When someone writes to you
            through a listing, their name, email address and message are emailed to you so you can
            reply; the website keeps no copy of the message.
          </li>
          <li>
            <strong>Artist Directory.</strong> If you&rsquo;re an Artist member, you can fill in a
            public listing: your act&rsquo;s name, a photo, your website and social links, and an
            email address or phone number if you want them shown. Anyone can see it, and search
            engines can find it. It shows only while your membership is active, and you can opt out,
            or back in, on My Account. While it shows, its photo is also on the Events page, beside
            the gigs you send in. If you&rsquo;re under 18, you need a parent&rsquo;s or
            guardian&rsquo;s permission to publish your contact details.
          </li>
          <li>
            <strong>Gigs members send.</strong> The gig&rsquo;s details and photo, and your name, go
            to the Society&rsquo;s editors, who review the gig before it appears on the calendar. If
            you&rsquo;re a venue director, the website keeps a record of which venue is yours, and
            the editors see that an event there came from its director.
          </li>
          <li>
            <strong>Volunteer sign-ups.</strong> What you write in the volunteer form is emailed to
            the Society&rsquo;s volunteer coordinator. The website keeps no copy.
          </li>
          <li>
            <strong>Newsletter sign-ups.</strong> Your email address goes to MailerLite, the service
            that sends the Society&rsquo;s newsletter.
          </li>
          <li>
            <strong>Spam limits.</strong> To stop the website&rsquo;s public forms being used for
            spam, it counts how often each email address and each network uses them in a day. It
            keeps a scrambled form of both (a hash), never the address itself, and deletes them once
            they&rsquo;re more than a day old, the next time the form is used.
          </li>
          <li>
            <strong>Technical records.</strong> Like most websites, ours is run by services that
            keep short-lived technical records of each visit, such as your internet address, your
            browser and the pages you open, to run the site and protect it.
          </li>
        </ul>

        <h2>Cookies</h2>
        <p>
          The website uses only the cookies it needs to work: some keep you signed in, and others
          let the Society&rsquo;s editors preview changes before they publish them. The Membership
          page also keeps a note in your browser tab while you pay on Zeffy, so the thank-you page
          can tell when your membership is confirmed. There are no advertising cookies and no
          analytics.
        </p>
        <p>
          Videos from YouTube or Vimeo, music players from Bandcamp and Zeffy&rsquo;s forms come
          from those services, which have their own privacy policies and may set cookies when you
          use them. YouTube videos play in YouTube&rsquo;s privacy-enhanced mode, and we ask Vimeo
          not to track you.
        </p>

        <h2>How we use it</h2>
        <ul>
          <li>
            To run your membership: to record your payments, send your welcome email, renewal
            reminders and other notes about your membership, and show your membership on My Account.
          </li>
          <li>To show members-only pages, events, files and perks to members.</li>
          <li>To run the classifieds, the Artist Directory and the events calendar.</li>
          <li>To send the newsletter and event announcements you choose to get.</li>
          <li>To answer your questions, and to keep the website and its members safe.</li>
        </ul>
        <p>
          We don&rsquo;t sell or rent your personal information, and we don&rsquo;t use it for
          advertising.
        </p>

        <h2>Who sees it</h2>
        <p>
          Within the Society, volunteers see only what their role needs: administrators and the
          membership manager see member records and payments, editors see the gigs members send, and
          the classifieds moderator sees listings waiting for review.
        </p>
        <p>These services help us run the website, and handle your information only to do so:</p>
        <ul>
          <li>
            Zeffy: memberships, tickets and donations, with their receipts. When you change your
            name, phone number or email address on My Account, the website changes them on Zeffy
            too.
          </li>
          <li>Supabase: accounts and the membership records.</li>
          <li>Netlify: hosting the website.</li>
          <li>Sanity: the website&rsquo;s pages, posts and events, and the gigs members send.</li>
          <li>Resend: sending the website&rsquo;s emails.</li>
          <li>
            MailerLite: the newsletter, and the member lists that let us email the right members. It
            gets your name and email address, and whether your membership is active, ending soon or
            lapsed, and at which level.
          </li>
        </ul>
        <p>
          Most of these services store data in the United States. We also share information when the
          law requires it.
        </p>

        <h2>How long we keep it</h2>
        <p>
          Payment records follow the retention policy of Zeffy, which processes payments through
          Stripe. The Society keeps its own records for at most 5 years after a membership ends. A
          classifieds listing is deleted, with its photos, 30 days after it expires. An Artist
          Directory listing leaves the directory when your membership ends or you opt out, and we
          delete it with the rest of your records.
        </p>

        <h2>Your choices</h2>
        <ul>
          <li>
            Change your name, phone number, sign-in email address and password on{" "}
            <Link href={ACCOUNT_PATH}>My Account</Link>, and choose there which emails you get.
            Every newsletter also has an unsubscribe link.
          </li>
          <li>Turn automatic renewal off, or change your card, on Zeffy.</li>
          <li>
            Ask us for a copy of your information, to correct it, or to delete your account, by
            email to <SocietyEmail />. The Society has 90 days to comply.
          </li>
        </ul>

        <h2>Age</h2>
        <p>{AGE_RULE}</p>

        <h2>Keeping it safe</h2>
        <p>
          The website uses encrypted connections, and members-only content and member records can be
          read only by the people allowed to see them. No website can promise perfect security, so
          please choose a password you don&rsquo;t use anywhere else.
        </p>

        <h2>Changes to this policy</h2>
        <p>
          The Society may update this policy for any reason at any time, but isn&rsquo;t obliged to.
          When it changes, the new version appears here with its date. Our{" "}
          <Link href={TERMS_PATH}>terms of use</Link> cover the rest of how the website works.
        </p>

        <h2>Questions</h2>
        <p>
          Questions about this policy or your information? Get in touch through the{" "}
          <Link href={CONTACT_PATH}>contact page</Link>.
        </p>
      </LegalText>
    </>
  );
}
