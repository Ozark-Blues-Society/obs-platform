// Form state for changing the sign-in email address (op-0vy.31), and the wording members see for
// each outcome. Kept free of server code so the forms and the unit tests can import it.

import { looksLikeEmail, normalizeEmail, type AuthErrorLike } from "./sign-in-state";

/** Where members change their sign-in address. */
export const EMAIL_CHANGE_PATH = "/account/email";

/** The form on EMAIL_CHANGE_PATH, which asks for the change. */
export type EmailChangeState =
  | { status: "idle" }
  /** Supabase Auth emailed a link to `current` and one to `email`, the new address. */
  | { status: "sent"; current: string; email: string }
  | { status: "error"; email: string; message: string };

/** The button on the page a confirmation link opens, which uses the link. */
export type ConfirmEmailChangeState =
  | { status: "idle" }
  /** One of the two links is used; the address changes once the other one is too. */
  | { status: "confirmed-one" }
  /** Both are used: the member signs in with `email` from now on. */
  | { status: "changed"; email: string }
  /** The link was used already, expired, or was never a link. */
  | { status: "expired" }
  /** Something went wrong; the link may still work. */
  | { status: "error"; message: string };

export const EMAIL_CHANGE_MESSAGES = {
  hint: "We'll email a link to this address, and another to the address you sign in with now.",
  missing: "Enter your new email address.",
  invalid: "Enter an email address like name@example.com.",
  same: "That's already your sign-in address. To change it, enter a different one.",
  taken:
    "Another account already uses that address, so it can't be yours too. If both accounts are yours, ask the Society to combine them.",
  tooSoon: "We emailed you confirmation links moments ago. Wait a minute, then try again.",
  tooManyAttempts: "Too many tries. Wait a few minutes, then try again.",
  unavailable:
    "Your sign-in address can't be changed right now. Please try again in a few minutes.",
  confirmUnavailable:
    "The change couldn't be confirmed right now. Please try again in a few minutes.",
} as const;

export type NewEmailCheck =
  { ok: true; email: string } | { ok: false; email: string; message: string };

/**
 * Checks the new address the way Supabase Auth will, so members get a clear message instead of a
 * refusal, and that it isn't the address they already sign in with (`current`). Supabase Auth
 * would accept that, change nothing and email nobody.
 */
export function checkNewEmail(value: FormDataEntryValue | null, current: string): NewEmailCheck {
  const email = normalizeEmail(value);
  if (!email) {
    return { ok: false, email, message: EMAIL_CHANGE_MESSAGES.missing };
  }
  if (!looksLikeEmail(email)) {
    return { ok: false, email, message: EMAIL_CHANGE_MESSAGES.invalid };
  }
  if (email === normalizeEmail(current)) {
    return { ok: false, email, message: EMAIL_CHANGE_MESSAGES.same };
  }
  return { ok: true, email };
}

/** What to tell a member whose change of address Supabase Auth refused. */
export function emailChangeProblem(error: AuthErrorLike): string {
  switch (error.code) {
    case "email_exists":
      // Accounts come only from joining (sign-ups are off), so this is another member's account,
      // or a second one of the member's own. Saying so tells a signed-in member that an address
      // has an account here; the sign-in form doesn't, but its visitors aren't signed in.
      return EMAIL_CHANGE_MESSAGES.taken;
    case "validation_failed":
    case "email_address_invalid":
      return EMAIL_CHANGE_MESSAGES.invalid;
    case "over_email_send_rate_limit":
      // Supabase Auth's least time between two of a member's change emails (one second locally,
      // a minute or so on hosted projects), or the project's hourly email cap.
      return EMAIL_CHANGE_MESSAGES.tooSoon;
    case "over_request_rate_limit":
      return EMAIL_CHANGE_MESSAGES.tooManyAttempts;
    default:
      return EMAIL_CHANGE_MESSAGES.unavailable;
  }
}
