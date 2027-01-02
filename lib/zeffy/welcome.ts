// The welcome email for someone whose first membership a Zeffy payment just started (backlog M-5,
// E-1's emails/welcome.tsx): their level, when it ends or renews, what the level includes (the site
// settings' benefits table, C-1), for an Artist their place in the Artist Directory, and a one-time
// link that signs them in to My Account. Zeffy emails the receipt (decision 0007), so this is the
// only email a payment sends.
import { renderEmail } from "@/emails/render";
import WelcomeEmail from "@/emails/welcome";
import type { SendEmail } from "@/lib/email/send";
import type { MembershipLevel } from "@/sanity/schemas/options";
import type { SendWelcome } from "./payments";

export interface WelcomeOptions {
  /** Sends one email (lib/email/send.ts). */
  send: SendEmail;
  /** The site's address, for the links. */
  siteUrl: string;
  /** The benefits of a level, in the site's order; empty when they can't be read. */
  benefits(level: MembershipLevel): Promise<readonly string[]>;
  /** A one-time sign-in link for this address (lib/zeffy/payment-store.ts). */
  signInLink(email: string): Promise<string>;
}

/**
 * Sends the welcome email. Without benefits or a sign-in link (Sanity or Supabase Auth didn't
 * answer), it still goes, without the list, and with a button that opens My Account instead.
 * Each one carries a new sign-in link, which ends the link in the one before, so Resend refuses a
 * second one under the same idempotency key within 24 hours (HTTP 409, a different payload): only
 * the run that takes the email (PaymentStore.claimWelcome) sends it.
 */
export function createWelcomeSender(options: WelcomeOptions): SendWelcome {
  return async (welcome) => {
    const [benefits, signInUrl] = await Promise.all([
      options.benefits(welcome.level).catch(() => []),
      options.signInLink(welcome.email).catch((error: unknown) => {
        console.error(
          `No sign-in link for the welcome email of payment ${welcome.zeffyPaymentId}:`,
          error instanceof Error ? error.message : error,
        );
        return undefined;
      }),
    ]);
    const email = await renderEmail(WelcomeEmail, {
      siteUrl: options.siteUrl,
      signInUrl,
      firstName: welcome.firstName,
      level: welcome.level,
      expiresAt: welcome.expiresAt,
      autoRenew: welcome.autoRenew,
      optedOut: welcome.optedOut,
      benefits,
    });
    await options.send({
      to: welcome.email,
      ...email,
      idempotencyKey: `welcome/${welcome.zeffyPaymentId}`,
    });
  };
}
