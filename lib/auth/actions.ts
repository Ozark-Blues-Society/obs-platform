"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { followEmailChange } from "@/lib/account/email-change";
import { createAuth } from "@/lib/supabase/server";
import {
  EMAIL_CHANGE_MESSAGES,
  EMAIL_CHANGE_PATH,
  checkNewEmail,
  emailChangeProblem,
  type ConfirmEmailChangeState,
  type EmailChangeState,
} from "./email-change-state";
import { safeNextPath } from "./next-path";
import {
  PASSWORD_MESSAGES,
  checkNewPassword,
  passwordUpdateProblem,
  type SetPasswordState,
} from "./password-state";
import {
  MESSAGES,
  emailLinkResult,
  looksLikeEmail,
  normalizeEmail,
  passwordErrorMessage,
  SIGN_IN_LINK_MIN_MS,
  type EmailLinkState,
  type PasswordState,
} from "./sign-in-state";
import { getSignInEmail, hasRecentSignIn, requireUser } from "./user";

/**
 * Emails a sign-in link (supabase/templates/magic-link.html). It never creates an account: people
 * become members by joining, so an unknown address just gets no email.
 */
export async function sendSignInLink(
  _previous: EmailLinkState,
  formData: FormData,
): Promise<EmailLinkState> {
  const email = normalizeEmail(formData.get("email"));
  if (!email) {
    return { status: "error", email, message: MESSAGES.emailMissing };
  }
  if (!looksLikeEmail(email)) {
    return { status: "error", email, message: MESSAGES.emailInvalid };
  }

  // Every answer from here on waits for this, whatever Supabase said and however fast.
  const minimum = new Promise((resolve) => setTimeout(resolve, SIGN_IN_LINK_MIN_MS));
  try {
    return await askForSignInLink(email);
  } finally {
    await minimum;
  }
}

async function askForSignInLink(email: string): Promise<EmailLinkState> {
  try {
    const auth = await createAuth();
    const { error } = await auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    const result = emailLinkResult(email, error);
    if (error?.code === "over_email_send_rate_limit") {
      // The form still says "sent" (see emailLinkResult). Supabase uses this code both for a
      // repeat request soon after the last link and for the project's hourly email cap, when no
      // email goes out at all, so log it: a day that hits the cap then shows up in the logs.
      console.warn(
        "A sign-in link wasn't sent (Supabase email rate limit):",
        error.code,
        error.message,
      );
    }
    if (result.status === "error" && result.message === MESSAGES.unavailable) {
      console.error("Sending a sign-in link failed:", error?.code, error?.message);
    }
    return result;
  } catch (cause) {
    console.error("Sending a sign-in link failed:", cause);
    return { status: "error", email, message: MESSAGES.unavailable };
  }
}

/**
 * Finishes signing in from an emailed link, when the member presses the button on the page the link
 * opens (app/(site)/auth/confirm/page.tsx). Verifying the link's one-time token hash here, on the
 * server, starts the session, so the link works on whichever device opens it. Opening the link
 * doesn't verify anything, so mail systems that open links to scan them can't use it up.
 */
export async function confirmSignIn(formData: FormData): Promise<void> {
  const tokenHash = formData.get("token_hash");
  let signedIn = false;

  if (typeof tokenHash === "string" && tokenHash !== "") {
    try {
      const auth = await createAuth();
      const { error } = await auth.verifyOtp({ type: "email", token_hash: tokenHash });
      signedIn = !error;
      // "otp_expired" covers links that are used, expired or made up. Anything else is a fault.
      if (error && error.code !== "otp_expired") {
        console.error("Finishing an email-link sign-in failed:", error.code, error.message);
      }
    } catch (cause) {
      console.error("Finishing an email-link sign-in failed:", cause);
    }
  }

  // Outside the try block: redirect() works by throwing.
  redirect(signedIn ? safeNextPath(formData.get("next")) : "/sign-in?error=link-expired");
}

/** Signs in with an email address and password, then goes to the page that asked (`next`). */
export async function signInWithPassword(
  _previous: PasswordState,
  formData: FormData,
): Promise<PasswordState> {
  const email = normalizeEmail(formData.get("email"));
  const password = formData.get("password");
  if (!email || typeof password !== "string" || password === "") {
    return { status: "error", email, message: MESSAGES.passwordMissing };
  }

  try {
    const auth = await createAuth();
    const { error } = await auth.signInWithPassword({ email, password });
    if (error) {
      const message = passwordErrorMessage(error);
      if (message === MESSAGES.unavailable) {
        console.error("Password sign-in failed:", error.code, error.message);
      }
      return { status: "error", email, message };
    }
  } catch (cause) {
    console.error("Password sign-in failed:", cause);
    return { status: "error", email, message: MESSAGES.unavailable };
  }

  // Outside the try block: redirect() works by throwing.
  redirect(safeNextPath(formData.get("next")));
}

/**
 * Sets a new password for the signed-in member: a first one (members who join online or are
 * imported start with email links only), a change, or a replacement for a forgotten one after
 * signing in with an email link. Supabase Auth also ends the member's other sessions.
 */
export async function setPassword(
  _previous: SetPasswordState,
  formData: FormData,
): Promise<SetPasswordState> {
  // Anyone can call a Server Function, so check the session here, not only on the page.
  await requireUser("/account/password");

  const check = checkNewPassword(formData.get("password"), formData.get("confirm"));
  if (!check.ok) {
    return { status: "error", field: check.field, message: check.message };
  }

  try {
    const auth = await createAuth();
    const { error } = await auth.updateUser({ password: check.password });
    if (error) {
      const problem = passwordUpdateProblem(error);
      if (problem.message === PASSWORD_MESSAGES.unavailable) {
        console.error("Setting a password failed:", error.code, error.message);
      }
      return { status: "error", ...problem };
    }
  } catch (cause) {
    console.error("Setting a password failed:", cause);
    return { status: "error", field: "password", message: PASSWORD_MESSAGES.unavailable };
  }
  return { status: "saved" };
}

/**
 * Asks Supabase Auth to change the signed-in member's sign-in address (op-0vy.31). Auth emails a
 * confirmation link (supabase/templates/email-change.html) to the address they sign in with now and
 * another to the new one, and changes the address once both are used (confirmEmailChange). That
 * takes secure email change and email confirmations both on (double_confirm_changes and
 * enable_confirmations in supabase/config.jsonc): with confirmations off, either link alone would
 * do. Until then the member signs in with their current address, and nothing else changes. Asking
 * needs a sign-in on this device within the last RECENT_SIGN_IN_MINUTES (hasRecentSignIn), so a
 * device left signed in, or a copied session, can't start a change.
 */
export async function requestEmailChange(
  _previous: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  // Anyone can call a Server Function, so check the session here, not only on the page.
  const user = await requireUser(EMAIL_CHANGE_PATH);
  if (!(await hasRecentSignIn())) {
    return { status: "sign-in-again" };
  }
  const typed = formData.get("email");

  let current: string;
  try {
    current = await getSignInEmail(user);
  } catch (cause) {
    console.error("Asking to change a sign-in address failed:", cause);
    return {
      status: "error",
      email: normalizeEmail(typed),
      message: EMAIL_CHANGE_MESSAGES.unavailable,
    };
  }
  const check = checkNewEmail(typed, current);
  if (!check.ok) {
    return { status: "error", email: check.email, message: check.message };
  }

  try {
    const auth = await createAuth();
    const { error } = await auth.updateUser({ email: check.email });
    if (error) {
      const message = emailChangeProblem(error);
      if (message === EMAIL_CHANGE_MESSAGES.unavailable) {
        // The code and status only: some of Auth's messages repeat the address.
        console.error("Asking to change a sign-in address failed:", error.code, error.status);
      }
      return { status: "error", email: check.email, message };
    }
  } catch (cause) {
    console.error("Asking to change a sign-in address failed:", cause);
    return { status: "error", email: check.email, message: EMAIL_CHANGE_MESSAGES.unavailable };
  }
  return { status: "sent", current, email: check.email };
}

/**
 * Uses one of the two links that confirm a change of sign-in address, when the member presses the
 * button on the page the link opens (app/(site)/auth/confirm/page.tsx). As with confirmSignIn,
 * opening the link verifies nothing, so mail systems that open links to scan them can't use it up.
 * Supabase Auth counts the first link; the second changes the address and starts a session for the
 * member on this device. Then MailerLite and Zeffy follow the new address (followEmailChange).
 */
export async function confirmEmailChange(
  _previous: ConfirmEmailChangeState,
  formData: FormData,
): Promise<ConfirmEmailChangeState> {
  const tokenHash = formData.get("token_hash");
  if (typeof tokenHash !== "string" || tokenHash === "") {
    return { status: "expired" };
  }

  try {
    const auth = await createAuth();
    const { data, error } = await auth.verifyOtp({ type: "email_change", token_hash: tokenHash });
    if (error) {
      // "otp_expired" covers links that are used, expired or made up. Anything else is a fault.
      if (error.code === "otp_expired") {
        return { status: "expired" };
      }
      console.error("Confirming a change of sign-in address failed:", error.code, error.status);
      return { status: "error", message: EMAIL_CHANGE_MESSAGES.confirmUnavailable };
    }
    // The first link answers without a session; the second with the member's, at the new address.
    const user = data.session?.user;
    if (!user?.email) {
      return { status: "confirmed-one" };
    }
    const { id, email } = user;
    after(() => followEmailChange(id, email));
    return { status: "changed", email };
  } catch (cause) {
    console.error("Confirming a change of sign-in address failed:", cause);
    return { status: "error", message: EMAIL_CHANGE_MESSAGES.confirmUnavailable };
  }
}

/** Signs out on this device only (other devices stay signed in) and returns to the home page. */
export async function signOut(): Promise<void> {
  const auth = await createAuth();
  const { error } = await auth.signOut({ scope: "local" });
  if (error) {
    // With scope "local", Supabase clears this device's session cookies before it calls the Auth
    // server, so the member is signed out here even when that call fails.
    console.error("Revoking the session on sign-out failed:", error.code, error.message);
  }
  redirect("/");
}
