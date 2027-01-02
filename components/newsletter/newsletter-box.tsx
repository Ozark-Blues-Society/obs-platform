import { serverEnv } from "@/lib/env/server";
import { newsletterSignupAction } from "@/lib/newsletter/signup";
import { NewsletterSignup } from "./newsletter-signup";

/**
 * The newsletter signup box (decision 0015), while MailerLite is connected (MAILERLITE_API_KEY);
 * until then nothing at all, so the page has no gap for it. `className` places it on the page.
 * Render it where the page already renders at request time, so the key is read then, never when the
 * site is built, and its Server Function seals in the moment the page was made
 * (lib/newsletter/signup.ts).
 */
export function NewsletterBox({ className }: { className?: string }) {
  if (!serverEnv("MAILERLITE_API_KEY").MAILERLITE_API_KEY) return null;
  return (
    <div className={className}>
      <NewsletterSignup action={newsletterSignupAction()} />
    </div>
  );
}
