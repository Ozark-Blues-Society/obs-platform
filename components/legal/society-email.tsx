import { draftMode } from "next/headers";
import Link from "next/link";
import { WithSiteChrome } from "@/components/layout/with-site-chrome";
import { CONTACT_PATH } from "@/lib/site/navigation";

/**
 * The Society's email address in a sentence, as in "by email to ...". It comes from Site settings,
 * like the footer's and the Contact page's, so it's never in the code (decisions 0029 and 0032).
 * While Site settings have none, it points to the Contact page, which shows it once they do.
 */
export async function SocietyEmail() {
  const { isEnabled: isDraftMode } = await draftMode();
  return (
    <WithSiteChrome
      isDraftMode={isDraftMode}
      render={({ footer: { email } }) =>
        email ? (
          // An address too long for a phone's line breaks rather than running past the edge.
          <a href={email.href} className="wrap-anywhere">
            {email.text}
          </a>
        ) : (
          <>
            the address on our <Link href={CONTACT_PATH}>contact page</Link>
          </>
        )
      }
    />
  );
}
