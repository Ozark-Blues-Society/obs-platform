import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { LevelCards } from "@/components/join/level-cards";
import { SignedInNote, SignInFirst } from "@/components/join/sign-in-first";
import { PageHeader } from "@/components/layout/page-header";
import { findMyMembership, type MyMembership } from "@/lib/account/my-account";
import { benefitsByLevel } from "@/lib/join/benefits";
import { LOWEST_DUES } from "@/lib/members/levels";
import { loadJoinPageSettings } from "@/sanity/content/join-page";

export const metadata: Metadata = {
  title: "Membership · Ozark Blues Society",
  description: `Join the Ozark Blues Society or renew your membership: four levels from ${LOWEST_DUES} a year, and what each one includes.`,
};

// Membership Benefits & Join (backlog M-4, decision 0007): the four levels with their prices
// (lib/members/levels.ts) and benefits (Site settings), and a Join button for each that opens the
// Society's membership form on Zeffy, or for Sponsor its sponsor form (decision 0026). Members join
// and renew the same way (decision 0002); My Account's Renew and Join buttons and the renewal
// emails come here.
//
// Zeffy can't tell the site who paid, so the page asks people to sign in first and pay with the
// same email: the payment webhook (M-5) matches payments to members by that address. Zeffy's form
// sends the payer to /join/thanks afterwards (a setting on the form in Zeffy).
export default function JoinPage() {
  return (
    <>
      <PageHeader
        // One word, so hyphenation only splits it when it doesn't fit the line, as at twice the
        // text size on a phone. Where the browser can't hyphenate, the header breaks it anyway.
        title={<span className="hyphens-auto">Membership</span>}
        intro="Support live blues in the Ozarks, and get a lot back."
      />
      <div className="mx-auto w-full max-w-site px-gutter pt-8 pb-section">
        <div className="max-w-2xl">
          <Suspense fallback={null}>
            <YourMembership />
          </Suspense>
        </div>
        <section aria-labelledby="levels-heading" className="mt-10">
          <h2 id="levels-heading">Choose a membership</h2>
          <Suspense fallback={<p className="mt-5 text-muted">Loading the membership levels…</p>}>
            <Levels />
          </Suspense>
        </section>
      </div>
    </>
  );
}

async function YourMembership() {
  let membership: MyMembership | null;
  try {
    membership = await findMyMembership();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Reading the member's profile for the Join page failed:", error);
    membership = null;
  }
  return membership ? <SignedInNote membership={membership} /> : <SignInFirst />;
}

async function Levels() {
  const { benefits, form, sponsorForm, unavailable } = await loadJoinPageSettings();
  return (
    <LevelCards
      benefits={benefitsByLevel(benefits)}
      form={form}
      sponsorForm={sponsorForm}
      unavailable={unavailable}
    />
  );
}
