import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { ForClientReview, LegalText } from "@/components/legal/legal-text";
import { AGE_RULE } from "@/lib/members/levels";
import {
  ACCOUNT_PATH,
  CLASSIFIEDS_PATH,
  CONTACT_PATH,
  JOIN_PATH,
  PRIVACY_PATH,
} from "@/lib/site/navigation";

export const metadata: Metadata = {
  title: "Terms of use · Ozark Blues Society",
  description:
    "The terms for using the Ozark Blues Society's website: accounts, membership, the classifieds and what members post.",
};

// The terms of use (backlog P-7), with the Society's answers (decisions 0029, 0041, 0043 and 0044;
// approving legal text, refund wording included, is Parker's, docs/HUMAN_GATES.md). The refunds and
// "No guarantees" stay marked for review until the Society's lawyer has checked them. The
// membership and classifieds rules are the board's (docs/spec/board-decisions.md): when those
// change, change this too, and the date it was last updated.
export default function TermsPage() {
  return (
    <>
      <PageHeader
        title="Terms of use"
        intro="The rules for using this website, being a member and posting in the classifieds."
      />
      <LegalText>
        <p className="text-small text-muted">Last updated: December 30, 2026</p>
        <p>
          These terms apply to everyone who uses the website of the Ozark Blues Society of Northwest
          Arkansas Inc. (&ldquo;the Society&rdquo;, &ldquo;we&rdquo;). By using it, you agree to
          them. Our <Link href={PRIVACY_PATH}>privacy policy</Link> explains what we do with your
          information.
        </p>

        <h2>Your account</h2>
        <ul>
          <li>Give your real name and an email address that&rsquo;s yours.</li>
          <li>
            Keep your password and sign-in links to yourself: you&rsquo;re responsible for what
            happens under your account.
          </li>
          <li>We may suspend an account that breaks these terms.</li>
        </ul>

        <h2>Membership</h2>
        <ul>
          <li>{AGE_RULE}</li>
          <li>
            A membership lasts a year. Renewing before it ends adds a year from its end date, so
            your renewal date stays the same; renewing after it has ended starts a new year from the
            day you pay. The levels, their prices and what each includes are on the{" "}
            <Link href={JOIN_PATH}>Membership page</Link>.
          </li>
          <li>
            Members-only pages, events, files and perks are yours while your membership is active.
            They end on the day it ends: there&rsquo;s no grace period.
          </li>
          <li>
            Zeffy, our payment service, takes membership payments under its own terms. If you choose
            automatic renewal, Zeffy charges you each year until you turn it off on Zeffy.
          </li>
          <li>
            There are no refunds: all purchases are considered donations to the Society.{" "}
            <ForClientReview />
          </li>
          <li>
            The Society offers member perks, such as discounts and giveaways, in person. They may
            change, and they depend on what&rsquo;s available. Keep the perk codes on{" "}
            <Link href={ACCOUNT_PATH}>My Account</Link> and members-only content to yourself.
          </li>
        </ul>

        <h2>The classifieds</h2>
        <ul>
          <li>
            Anyone can read the <Link href={CLASSIFIEDS_PATH}>classifieds</Link>, except Member
            Connect, which is for members with an active membership. Members with an active
            membership can post listings in every category.
          </li>
          <li>
            A moderator reviews each listing before it appears. The Society may decline or remove
            any listing, and doesn&rsquo;t have to say why.
          </li>
          <li>
            Don&rsquo;t list anything illegal, hateful, adult or misleading, and don&rsquo;t list
            weapons or animals.
          </li>
          <li>
            A listing stays up for 60 days. You&rsquo;re reminded before it ends, and you can renew
            it.
          </li>
          <li>
            Post only what&rsquo;s true and yours to offer. Deals are between you and the other
            person: the Society doesn&rsquo;t check what&rsquo;s listed, take part in sales or
            guarantee anything. Take care when you meet someone or pay.
          </li>
          <li>
            Don&rsquo;t use a listing&rsquo;s contact form to send spam, sales pitches or anything
            abusive.
          </li>
        </ul>

        <h2>Gigs and other things you post</h2>
        <ul>
          <li>
            The Society&rsquo;s editors review the gigs members send. They may edit a gig before it
            appears on the calendar, or decline it.
          </li>
          <li>
            Artist members can have a listing in the public Artist Directory. The Society may hide
            any listing, and doesn&rsquo;t have to say why.
          </li>
          <li>
            What you post stays yours. You allow the Society to show it on this website, in its
            newsletter and on its social media.
          </li>
          <li>
            Post only what you have the right to share, such as photos you took or have permission
            to use.
          </li>
        </ul>

        <h2>Using the website</h2>
        <p>
          Don&rsquo;t misuse the website: don&rsquo;t try to get into parts of it you aren&rsquo;t
          allowed into, overload it, copy members&rsquo; details from it, or send spam through its
          forms.
        </p>

        <h2>The Society&rsquo;s content</h2>
        <p>
          The Society&rsquo;s name, logo, photos and words belong to the Society or are used with
          permission, and photographers are credited where their photos appear. Please ask before
          you reuse them.
        </p>

        <h2>Events</h2>
        <p>
          Event details come from the Society, venues and members, and they can change. Check with
          the venue or the organizer before you go.
        </p>

        <h2>Other websites</h2>
        <p>
          The website links to other websites and services, such as Zeffy, venues and social media.
          Their own terms and policies apply there.
        </p>

        <h2>No guarantees</h2>
        <p>
          We do our best to keep the website working and its information right, but we provide it as
          it is. As far as the law allows, the Society isn&rsquo;t responsible for losses that come
          from using it. <ForClientReview />
        </p>

        <h2>Changes to these terms</h2>
        <p>
          When these terms change, the new version appears here with its date. Using the website
          after that means you accept the new terms.
        </p>

        <h2>The law that applies</h2>
        <p>
          These terms are governed by the laws of the State of Arkansas and by applicable federal
          law.
        </p>

        <h2>Questions</h2>
        <p>
          Questions about these terms? Get in touch through the{" "}
          <Link href={CONTACT_PATH}>contact page</Link>.
        </p>
      </LegalText>
    </>
  );
}
