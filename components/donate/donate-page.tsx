import { PageHeader } from "@/components/layout/page-header";
import { loadDonatePageSettings } from "@/sanity/content/donate-page";
import { DonateContent } from "./donate-content";

/**
 * The Donate page (backlog P-6) with its words and form from Site settings. It reads the request,
 * so render it inside `<Suspense>`.
 */
export async function DonatePage() {
  const { intro, ...content } = await loadDonatePageSettings();
  return (
    <>
      <PageHeader title="Donate" intro={intro} />
      <div className="mx-auto w-full max-w-site px-gutter pt-8 pb-section">
        <DonateContent {...content} />
      </div>
    </>
  );
}
