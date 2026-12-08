// The volunteer sign-up form (backlog P-5): the checks and wording that the form and its Server
// Function share. No server code, so the form and the tests can use it.
import { looksLikeEmail } from "@/lib/auth/sign-in-state";

/** A way to help that the page's Form block offers, as a tick box. */
export type HelpOption = {
  /** What the tick box says, which keeps its edit markers in a preview. */
  label: string;
  /** The same words without edit markers: what the form sends, and the email shows. */
  value: string;
};

/** A field of the form that a problem can be about, also the name of its control. */
export type VolunteerField = "name" | "email" | "note";

/** The form as sent: each value as typed, and the ways to help that were ticked. */
export type VolunteerValues = Record<VolunteerField, string> & { helpWith: string[] };

/** The form after each try: what was typed comes back unless it went. */
export type VolunteerState =
  | { status: "idle" }
  | { status: "sent"; message: string }
  | {
      status: "error";
      /** The field the problem is about, or null for one with sending it. */
      field: VolunteerField | null;
      message: string;
      values: VolunteerValues;
    };

/** The most a name may hold. */
export const NAME_MAX_LENGTH = 100;

/** The most the note may hold. */
export const NOTE_MAX_LENGTH = 1000;

/**
 * How long after the page appears a sign-up may go: people take longer to fill in the form,
 * scripts that post at once don't (as decision 0009 does for the classifieds).
 */
export const MIN_SECONDS_TO_SIGN_UP = 3;

/** How many sign-ups one email address may send in a day: room to send a correction. */
export const SIGNUPS_PER_ADDRESS = 2;

/**
 * How many sign-ups one network address may send in a day: a household's, or a show's Wi-Fi during
 * a volunteer drive.
 */
export const SIGNUPS_PER_NETWORK = 10;

/**
 * How many sign-ups the site emails to the coordinator in a day, so a script spread over many
 * addresses and networks can't fill their inbox or use up the site's sending quota, which the
 * members' emails share.
 */
export const SIGNUPS_PER_DAY = 30;

export const VOLUNTEER_MESSAGES = {
  nameMissing: "Give your name, so the coordinator knows who you are.",
  nameTooLong: `Keep your name to ${NAME_MAX_LENGTH} characters.`,
  emailInvalid: "Enter your email address, such as name@example.com, so the coordinator can reply.",
  noteTooLong: `Keep your note to ${NOTE_MAX_LENGTH.toLocaleString("en-US")} characters.`,
  tooQuick: "That was quick. Check your details, then send them again.",
  addressLimit: `This email address has sent ${SIGNUPS_PER_ADDRESS} sign-ups today, the most there can be in a day, so this one wasn't sent. The volunteer coordinator will be in touch.`,
  // The limit counts by network address, so the visitor may share the connection with whoever
  // sent the others.
  networkLimit: `Your internet connection has sent ${SIGNUPS_PER_NETWORK} sign-ups today, the most there can be in a day, so this one wasn't sent. Please try again tomorrow.`,
  siteLimit:
    "The form has had a lot of sign-ups today, so it can't take more until tomorrow. Please try again then.",
  unavailable: "Your sign-up wasn't sent. Please try again in a few minutes.",
} as const;

/** What the visitor reads once their sign-up has gone. */
export function sentMessage(email: string): string {
  return `Thanks for signing up! Our volunteer coordinator will be in touch at ${email}.`;
}

/**
 * A field people never see or reach (the form hides it), named so that form-filling bots put
 * something in it: a value there means a bot sent the form.
 */
export const TRAP_FIELD = "website";

/**
 * The form's values from its form data: anything missing is empty, and of the ways to help, only
 * those the page offered (`offered`), each once, in the page's order.
 */
export function readVolunteerForm(formData: FormData, offered: readonly string[]): VolunteerValues {
  const text = (name: VolunteerField) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const ticked = new Set(formData.getAll("helpWith"));
  return {
    name: text("name"),
    email: text("email"),
    helpWith: offered.filter((option) => ticked.has(option)),
    note: text("note"),
  };
}

/** Whether the hidden field was filled in: only scripts do that. */
export function trapFilled(formData: FormData): boolean {
  const trap = formData.get(TRAP_FIELD);
  return typeof trap === "string" && trap.trim() !== "";
}

/**
 * The form's values as the coordinator will read them, or the first problem, in the order the
 * fields appear: the name on one line, the address trimmed, the note with plain line breaks.
 */
export function checkVolunteerSignup(
  values: VolunteerValues,
): { signup: VolunteerValues } | { field: VolunteerField; problem: string } {
  const name = values.name.trim().replace(/\s+/g, " ");
  if (!name) return { field: "name", problem: VOLUNTEER_MESSAGES.nameMissing };
  if (name.length > NAME_MAX_LENGTH) {
    return { field: "name", problem: VOLUNTEER_MESSAGES.nameTooLong };
  }
  const email = values.email.trim();
  if (!looksLikeEmail(email)) return { field: "email", problem: VOLUNTEER_MESSAGES.emailInvalid };
  const note = values.note.replace(/\r\n?/g, "\n").trim();
  if (note.length > NOTE_MAX_LENGTH) {
    return { field: "note", problem: VOLUNTEER_MESSAGES.noteTooLong };
  }
  return { signup: { name, email, helpWith: values.helpWith, note } };
}
