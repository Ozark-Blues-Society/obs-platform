import "server-only";
import GigSubmittedEmail from "@/emails/gig-submitted";
import { renderEmail } from "@/emails/render";
import { getEmailSender } from "@/lib/email/send";
import { serverEnv } from "@/lib/env/server";
import { siteUrl } from "@/lib/site/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { studioBasePath } from "@/sanity/env";
import { memberSubmissionPath } from "@/sanity/paths";

// The email to the editors when a member sends a gig (decision 0003, backlog N-2), or a venue's
// director an event (backlog V-4): everyone with the Editor role gets one, with a link to the gig in
// the Content Studio. Members can't read other members' profiles, so the editors' addresses come
// through the service role, and only once the Server Function (gig-actions.ts) has checked the
// member and saved their gig.

/** The gig the email tells the editors about. */
export type GigNotice = {
  /** The event's ID, without "drafts.". */
  eventId: string;
  title: string;
  /** When it starts (ISO 8601). */
  start: string;
  venueName: string;
  /** Whether the member entered the venue: a draft too, for the editor to publish first. */
  newVenue: boolean;
  memberName: string;
  /** Whether they sent it as the venue's director (backlog V-4), who sends several in a sitting. */
  fromDirector: boolean;
};

type EditorRow = { profile_id?: unknown; profiles?: { email?: unknown; first_name?: unknown } };

const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * Emails everyone with the Editor role about the gig, one email each, through the site's one
 * sender (lib/email/send.ts: Mailpit locally and in tests, never real people). Resolves with how
 * many went out. A failure is logged, without anyone's address, and never thrown: the gig is saved
 * either way, and waits in the Studio's Member submissions list.
 */
export async function emailEditorsAboutGig(notice: GigNotice): Promise<number> {
  let editors: { profileId: string; email: string; firstName: string | null }[];
  let send: ReturnType<typeof getEmailSender>;
  let reviewUrl: string;
  let site: string;
  try {
    const { data, error } = await createAdminClient()
      .from("user_roles")
      .select("profile_id, profiles(email, first_name)")
      .eq("role", "editor");
    if (error) throw new Error(`reading the editors failed: ${error.code} ${error.message}`);
    editors = ((data ?? []) as EditorRow[]).flatMap((row) => {
      const email = row.profiles?.email;
      if (typeof row.profile_id !== "string" || typeof email !== "string" || !email) return [];
      const firstName = row.profiles?.first_name;
      return [
        {
          profileId: row.profile_id,
          email,
          firstName: typeof firstName === "string" ? firstName : null,
        },
      ];
    });
    site = siteUrl();
    reviewUrl = new URL(memberSubmissionPath(studioBasePath, notice.eventId), site).toString();
    send = getEmailSender(serverEnv("EMAIL_FROM", "RESEND_API_KEY", "MAILPIT_URL"));
  } catch (cause) {
    console.error(`Telling the editors about gig ${notice.eventId} failed: ${reasonOf(cause)}`);
    return 0;
  }
  if (editors.length === 0) {
    console.warn(`No one has the Editor role to tell about gig ${notice.eventId}.`);
    return 0;
  }

  let sent = 0;
  for (const editor of editors) {
    try {
      const rendered = await renderEmail(GigSubmittedEmail, {
        siteUrl: site,
        firstName: editor.firstName,
        gigTitle: notice.title,
        start: notice.start,
        venueName: notice.venueName,
        newVenue: notice.newVenue,
        memberName: notice.memberName,
        fromDirector: notice.fromDirector,
        reviewUrl,
      });
      // One email per gig and editor, even if this runs again.
      const idempotencyKey = `gig_submitted/${notice.eventId}/${editor.profileId}`;
      await send({ to: editor.email, ...rendered, idempotencyKey });
      sent += 1;
    } catch (cause) {
      console.error(
        `Emailing editor ${editor.profileId} about gig ${notice.eventId} failed: ${reasonOf(cause)}`,
      );
    }
  }
  return sent;
}
