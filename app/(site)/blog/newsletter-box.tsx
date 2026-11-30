import { NewsletterSignup } from "@/components/blog/newsletter-signup";
import { serverEnv } from "@/lib/env/server";
import { newsletterSignupAction } from "@/lib/newsletter/signup";

/**
 * The newsletter signup box (decision 0015), while MailerLite is connected (MAILERLITE_API_KEY);
 * nothing until then. Render it where the page already renders at request time, so the key is read
 * then, never when the site is built, and its Server Function seals in the moment the page was made
 * (lib/newsletter/signup.ts).
 */
export function NewsletterBox() {
  if (!serverEnv("MAILERLITE_API_KEY").MAILERLITE_API_KEY) return null;
  return <NewsletterSignup action={newsletterSignupAction()} />;
}
