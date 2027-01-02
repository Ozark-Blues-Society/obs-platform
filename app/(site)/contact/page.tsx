import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { ContactDetails } from "@/components/contact/contact-details";
import { PageHeader } from "@/components/layout/page-header";
import { WithSiteChrome } from "@/components/layout/with-site-chrome";

export const metadata: Metadata = {
  title: "Contact · Ozark Blues Society",
  description:
    "How to reach the Ozark Blues Society: its email address, phone number, mailing address and social media.",
};

// Contact (backlog P-7): how to reach the Society, where the footer of every email the website
// sends points people, since those come from an address nobody reads (decision 0005). The details
// are the footer's Site settings, read with the menus (sanity/site-chrome.ts), so the page is
// prerendered, and a change to them can take half an hour to show (sanity/live.ts). There's no
// contact form: the scope names none.
export default async function ContactPage() {
  const { isEnabled: isDraftMode } = await draftMode();
  return (
    <>
      <PageHeader
        title="Contact us"
        intro="Questions about membership, events or the Society? Here’s how to reach us."
      />
      <div className="mx-auto w-full max-w-site px-gutter pt-8 pb-section">
        <WithSiteChrome
          isDraftMode={isDraftMode}
          render={({ footer }) => <ContactDetails settings={footer} />}
        />
      </div>
    </>
  );
}
