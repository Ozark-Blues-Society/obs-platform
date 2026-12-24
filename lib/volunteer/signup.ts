import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { renderEmail } from "@/emails/render";
import VolunteerSignupEmail from "@/emails/volunteer-signup";
import { getEmailSender } from "@/lib/email/send";
import { serverEnv } from "@/lib/env/server";
import { clientNetwork } from "@/lib/site/client-address";
import { siteUrl } from "@/lib/site/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadVolunteerCoordinator } from "@/sanity/content/volunteer-coordinator";
import {
  checkVolunteerSignup,
  MIN_SECONDS_TO_SIGN_UP,
  readVolunteerForm,
  sentMessage,
  SIGNUPS_PER_ADDRESS,
  SIGNUPS_PER_DAY,
  SIGNUPS_PER_NETWORK,
  trapFilled,
  VOLUNTEER_MESSAGES,
  type VolunteerField,
  type VolunteerState,
} from "./signup-state";

// The volunteer sign-up form (backlog P-5): a page's Form block, such as on About & Volunteer.
// Anyone, visitors included, gives a name, an email address, the ways they can help and a note,
// and the site emails it to the volunteer coordinator, at the address in Site settings
// (sanity/content/volunteer-coordinator.ts), with the volunteer's address as the Reply-To, so the
// coordinator answers with Reply. Not a Server Function file: the page gets its Server Function
// from volunteerSignupAction() below, which seals in the ways to help the page offered and the
// time the page was made (Next.js encrypts what a Server Function closes over), so nobody can
// send a time of their own.
//
// The site keeps no copy of a sign-up: the email is the only one. Against scripts, the
// classifieds' checks (decision 0009; security review, "Public forms"), with no third party: a
// hidden field that people leave empty and scripts fill in, a few seconds between the page
// appearing and the sign-up going, and the database's daily limits per email address, per network
// address and for the whole site (supabase/migrations/20261208160000_volunteer_signups.sql), which
// count hashes of the addresses. The email says the address is unchecked and shows links as text
// (emails/volunteer-signup.tsx). Logs never hold an address or anything typed.

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** record_volunteer_signup()'s refusals, by error code: what the visitor reads, and the log. */
const REFUSALS = new Map<string, { message: string; log: string }>([
  [
    "OB501",
    {
      message: VOLUNTEER_MESSAGES.addressLimit,
      log: `its email address has reached its limit of ${SIGNUPS_PER_ADDRESS} a day`,
    },
  ],
  [
    "OB502",
    {
      message: VOLUNTEER_MESSAGES.networkLimit,
      log: `its network address has reached its limit of ${SIGNUPS_PER_NETWORK} a day`,
    },
  ],
  [
    "OB503",
    {
      message: VOLUNTEER_MESSAGES.siteLimit,
      log: `the site has reached its limit of ${SIGNUPS_PER_DAY} a day, so the rest of today's won't go either`,
    },
  ],
]);

/**
 * Emails the sign-up in the form to the volunteer coordinator. `offered` is the ways to help the
 * page's form offered, `pagePath` the page, and `shownAt` when it was made (milliseconds since
 * 1970), all three sealed into the page's Server Function.
 */
export async function sendVolunteerSignup(
  offered: readonly string[],
  pagePath: string,
  shownAt: number,
  formData: FormData,
): Promise<VolunteerState> {
  const values = readVolunteerForm(formData, offered);
  const fail = (message: string, field: VolunteerField | null = null): VolunteerState => ({
    status: "error",
    field,
    message,
    values,
  });

  // People never see the field; whatever fills it in is told the sign-up went, and nothing goes.
  if (trapFilled(formData)) {
    console.info("A volunteer sign-up filled in the hidden field: not sent.");
    return { status: "sent", message: sentMessage(values.email.trim()) };
  }
  const checked = checkVolunteerSignup(values);
  if ("problem" in checked) return fail(checked.problem, checked.field);
  if (Date.now() - shownAt < MIN_SECONDS_TO_SIGN_UP * 1000) {
    return fail(VOLUNTEER_MESSAGES.tooQuick);
  }
  const { name, email, helpWith, note } = checked.signup;

  try {
    const coordinator = await loadVolunteerCoordinator();
    // The page shows the form only while there's an address, but one made before it was taken
    // away can still get here.
    if (!coordinator) throw new Error("Site settings has no volunteer coordinator's address");

    // The limit counts by the visitor's network (an IPv6 address by its /64). Without an address
    // from the host (locally, say), there's no network limit: a made-up one per sign-up, rather
    // than one shared by everyone.
    const network = clientNetwork(await headers()) ?? `none:${randomUUID()}`;
    const admin = createAdminClient();
    const { data: recorded, error: recordError } = await admin.rpc("record_volunteer_signup", {
      p_email_hash: sha256(email.toLowerCase()),
      p_ip_hash: sha256(network),
      p_email_limit: SIGNUPS_PER_ADDRESS,
      p_ip_limit: SIGNUPS_PER_NETWORK,
      p_daily_limit: SIGNUPS_PER_DAY,
    });
    const refused = recordError && REFUSALS.get(recordError.code);
    if (refused) {
      console.info(`A volunteer sign-up wasn't sent: ${refused.log}.`);
      return fail(refused.message);
    }
    if (recordError || typeof recorded !== "number") {
      throw new Error(`recording the sign-up failed: ${recordError?.code} ${recordError?.message}`);
    }

    try {
      const props = { siteUrl: siteUrl(), pagePath, name, email, helpWith, note };
      const rendered = await renderEmail(VolunteerSignupEmail, props);
      const send = getEmailSender(serverEnv("EMAIL_FROM", "RESEND_API_KEY", "MAILPIT_URL"));
      await send({
        to: coordinator,
        replyTo: email,
        ...rendered,
        // The same sign-up twice (a retry) is delivered once. Everything in the email is in the
        // key, so a key never comes back with different contents, which Resend would refuse.
        idempotencyKey: `volunteer_signup/${sha256(JSON.stringify([coordinator, props]))}`,
      });
    } catch (cause) {
      // It didn't go, so it doesn't count against the visitor's day or the site's.
      const { error: undoError } = await admin
        .from("volunteer_signups")
        .delete()
        .eq("id", recorded);
      if (undoError)
        console.error("Taking back an unsent volunteer sign-up failed:", undoError.code);
      throw cause;
    }
  } catch (cause) {
    console.error(
      "Sending a volunteer sign-up failed:",
      cause instanceof Error ? cause.message : String(cause),
    );
    return fail(VOLUNTEER_MESSAGES.unavailable);
  }

  return { status: "sent", message: sentMessage(email) };
}

/**
 * The volunteer form's Server Function for the page being made at `pagePath`, whose Form block
 * offers the ways to help in `offered`. They and the time come back from the browser as they left,
 * encrypted by Next.js, so the form can tell a person, who takes a few seconds to fill it in, from
 * a script that posts at once.
 */
export function volunteerSignupAction(
  offered: readonly string[],
  pagePath: string,
): (previous: VolunteerState, formData: FormData) => Promise<VolunteerState> {
  const shownAt = Date.now();
  return async function signUp(_previous: VolunteerState, formData: FormData) {
    "use server";
    return sendVolunteerSignup(offered, pagePath, shownAt, formData);
  };
}
