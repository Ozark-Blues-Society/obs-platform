// Site settings' mailing address, for the monthly newsletter's footer (backlog E-4): MailerLite's
// terms ask for the sender's postal address in every newsletter. The Monthly digest screen
// (app/admin/digest) reads it here, on every visit and from Sanity's API rather than its CDN, so
// an address an editor has just published shows at once, as its warning promises. The site's
// footer reads the same field through getSiteChrome (sanity/site-chrome.ts), a cache entry that
// can keep the old answer for up to 15 minutes. The address is public: every page's footer
// shows it.
import "server-only";
import { isConfigured } from "../env";
import { client } from "../live";

export const MAILING_ADDRESS_QUERY = `*[_id == "siteSettings"][0].mailingAddress`;

/**
 * The published mailing address, trimmed, or null while there's none (or no Sanity project).
 * Throws when Sanity can't be read.
 */
export async function loadMailingAddress(): Promise<string | null> {
  if (!isConfigured) return null;
  const value = await client.fetch<unknown>(
    MAILING_ADDRESS_QUERY,
    {},
    { perspective: "published", stega: false, useCdn: false },
  );
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}
