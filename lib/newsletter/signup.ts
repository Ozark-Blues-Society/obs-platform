import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { serverEnv } from "@/lib/env/server";
import { getMailerLiteClient, MAILERLITE_ENV } from "@/lib/mailerlite/client";
import { subscribeToNewsletter } from "@/lib/mailerlite/topics";
import { clientNetwork } from "@/lib/site/client-address";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkEmail,
  MIN_SECONDS_TO_SIGN_UP,
  readSignupForm,
  SIGNUP_MESSAGES,
  SIGNUPS_PER_ADDRESS,
  SIGNUPS_PER_DAY,
  SIGNUPS_PER_NETWORK,
  type SignupState,
} from "./signup-state";

// The newsletter signup box on the home page and the blog (decisions 0015 and 0041): adds the
// address to MailerLite's Newsletter group, with MailerLite's double opt-in
// (lib/mailerlite/topics.ts). It goes through the site's server: no MailerLite script on the page.
// Not a Server Function file: the box gets its Server Function from newsletterSignupAction() below,
// which seals in the time the page was made (Next.js encrypts what a Server Function closes over),
// so nobody can send a time of their own.
//
// Anyone can send it, and each new address makes MailerLite email a link to confirm it from the
// Society's account. So it has the classifieds' checks against scripts (decision 0009; security
// review finding F6, bead op-3ad.2), with no third party: a hidden field that people leave empty
// and scripts fill in, a few seconds between the page appearing and the signup, and the
// database's daily limits per email address, per network address and for the whole site
// (supabase/migrations/20261130110000_newsletter_signups.sql).
//
// The answer is the same "done" for every address it passes on, whatever MailerLite made of it,
// and for every signup a check stopped, so it tells nobody who is on the list, who signed up today
// or what stopped them. Logs give counts, never the address.

const DONE: SignupState = { status: "done" };

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** record_newsletter_signup()'s refusals, by error code, as the log gives them. */
const REFUSALS = new Map<string, () => void>([
  [
    "OB301",
    () =>
      console.info(
        `A newsletter signup wasn't passed on to MailerLite: its email address has reached its limit of ${SIGNUPS_PER_ADDRESS} a day.`,
      ),
  ],
  [
    "OB302",
    () =>
      console.info(
        `A newsletter signup wasn't passed on to MailerLite: its network address has reached its limit of ${SIGNUPS_PER_NETWORK} a day.`,
      ),
  ],
  [
    "OB303",
    () =>
      console.warn(
        `A newsletter signup wasn't passed on to MailerLite: the site has reached its limit of ${SIGNUPS_PER_DAY} a day, so the rest of today's won't be either.`,
      ),
  ],
]);

/**
 * Signs the address in the form up for the newsletter. `shownAt` is when the page with the box was
 * made (milliseconds since 1970), sealed into the page's Server Function.
 */
export async function signUpForNewsletter(
  shownAt: number,
  formData: FormData,
): Promise<SignupState> {
  const { email, trapped } = readSignupForm(formData);
  const problem = checkEmail(email);
  if (problem) return { status: "error", field: "email", message: problem, email };

  // People never see the hidden field, and take a few seconds to reach the box and type an
  // address: whatever fills the field in, or answers sooner, is told it's done, and nothing goes on.
  if (trapped) {
    console.info("A newsletter signup filled in the hidden field: not passed on to MailerLite.");
    return DONE;
  }
  const seconds = (Date.now() - shownAt) / 1000;
  if (seconds < MIN_SECONDS_TO_SIGN_UP) {
    console.info(
      `A newsletter signup came ${seconds.toFixed(1)} s after the page was made, sooner than people type: not passed on to MailerLite.`,
    );
    return DONE;
  }

  const unavailable: SignupState = {
    status: "error",
    field: null,
    message: SIGNUP_MESSAGES.unavailable,
    email,
  };
  try {
    // Null while MAILERLITE_API_KEY isn't set: the box is hidden then, but a page loaded before,
    // or a request made by hand, can still get here.
    const client = getMailerLiteClient(serverEnv(...MAILERLITE_ENV));
    if (!client) return unavailable;

    // The limit counts by the visitor's network (an IPv6 address by its /64). Without an address
    // from the host (locally, say), there's no network limit: a made-up one per signup, rather than
    // one shared by everyone.
    const network = clientNetwork(await headers()) ?? `none:${randomUUID()}`;
    const admin = createAdminClient();
    const { data: recorded, error: recordError } = await admin.rpc("record_newsletter_signup", {
      p_email_hash: sha256(email),
      p_ip_hash: sha256(network),
      p_email_limit: SIGNUPS_PER_ADDRESS,
      p_ip_limit: SIGNUPS_PER_NETWORK,
      p_daily_limit: SIGNUPS_PER_DAY,
    });
    const refused = recordError && REFUSALS.get(recordError.code);
    if (refused) {
      refused();
      return DONE;
    }
    if (recordError || typeof recorded !== "number") {
      throw new Error(`recording the signup failed: ${recordError?.code} ${recordError?.message}`);
    }

    try {
      if ((await subscribeToNewsletter(client, email)) === "refused") {
        console.info(
          "MailerLite refused a newsletter signup (422): an address it won't take, or someone who unsubscribed, bounced or marked a campaign as spam.",
        );
      }
    } catch (cause) {
      // MailerLite didn't take it, so it doesn't count against the address's day: they're asked
      // to try again.
      const { error: undoError } = await admin
        .from("newsletter_signups")
        .delete()
        .eq("id", recorded);
      if (undoError)
        console.error("Taking back a failed newsletter signup failed:", undoError.code);
      throw cause;
    }
  } catch (error) {
    console.error(
      "A newsletter signup failed:",
      error instanceof Error ? error.message : String(error),
    );
    return unavailable;
  }
  return DONE;
}

/**
 * The signup box's Server Function for the page being made. The time comes back from the browser
 * as it left, encrypted by Next.js, so the box can tell a person, who takes a few seconds to type
 * an address, from a script that posts at once.
 */
export function newsletterSignupAction(): (
  previous: SignupState,
  formData: FormData,
) => Promise<SignupState> {
  const shownAt = Date.now();
  return async function signUp(_previous: SignupState, formData: FormData) {
    "use server";
    return signUpForNewsletter(shownAt, formData);
  };
}
