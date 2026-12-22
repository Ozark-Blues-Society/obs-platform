// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OutgoingEmail } from "@/lib/email/send";
import type { GigNotice } from "./editor-notice";

// Stand-ins for Supabase with the service role (the editors, as user_roles joined to profiles
// returns them) and for the email sender. Every read is recorded in `calls`.
const db = vi.hoisted(() => ({
  editors: [] as unknown[],
  readError: null as { code: string; message: string } | null,
  /** Addresses the sender refuses. */
  refused: new Set<string>(),
  calls: [] as unknown[][],
  sent: [] as OutgoingEmail[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const builder = {
        select: (columns: string) => {
          db.calls.push(["select", table, columns]);
          return builder;
        },
        eq: async (column: string, value: unknown) => {
          db.calls.push(["eq", table, column, value]);
          return { data: db.readError ? null : db.editors, error: db.readError };
        },
      };
      return builder;
    },
  }),
}));
vi.mock("@/lib/email/send", () => ({
  getEmailSender: () => async (email: OutgoingEmail) => {
    if (db.refused.has(email.to)) throw new Error("Resend refused the email (HTTP 422)");
    db.sent.push(email);
    return { id: `email-${db.sent.length}` };
  },
}));

const { emailEditorsAboutGig } = await import("./editor-notice");

const EVENT_ID = "3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b";
const REVIEW_URL = `https://obs.example.org/studio/structure/memberSubmissions;${EVENT_ID}`;

const NOTICE: GigNotice = {
  eventId: EVENT_ID,
  title: "The Mavis Crane Band",
  // 8 PM on Friday, January 29, 2027, Central Time.
  start: "2027-01-30T02:00:00.000Z",
  venueName: "Old Mill Music Hall",
  newVenue: false,
  memberName: "Marcus Lane",
  fromDirector: false,
};

/** An editor as user_roles with profiles(email, first_name) returns them. */
const editor = (n: number, profile: object = {}) => ({
  profile_id: `00000000-0000-4000-8100-00000000000${n}`,
  profiles: { email: `editor${n}@example.com`, first_name: `Robin${n}`, ...profile },
});

beforeEach(() => {
  process.env.SITE_URL = "https://obs.example.org";
  Object.assign(db, { editors: [], readError: null, refused: new Set(), calls: [], sent: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("emailEditorsAboutGig", () => {
  it("emails everyone with the Editor role, one email each, with a link to the gig", async () => {
    db.editors = [editor(3), editor(7)];
    expect(await emailEditorsAboutGig(NOTICE)).toBe(2);

    // The editors come from the service role, by their role.
    expect(db.calls).toEqual([
      ["select", "user_roles", "profile_id, profiles(email, first_name)"],
      ["eq", "user_roles", "role", "editor"],
    ]);
    expect(db.sent.map((email) => email.to)).toEqual([
      "editor3@example.com",
      "editor7@example.com",
    ]);
    for (const [index, n] of [3, 7].entries()) {
      const email = db.sent[index];
      expect(email.subject).toBe("A gig is waiting for an editor: The Mavis Crane Band");
      expect(email.text).toContain(`A gig is waiting for you, Robin${n}`);
      expect(email.text).toContain("Marcus Lane sent a gig from My Account.");
      expect(email.text).toMatch(/Gig +The Mavis Crane Band\n/);
      expect(email.text).toMatch(/When +Friday, January 29, 2027, 8:00\u00a0PM\n/);
      expect(email.text).toMatch(/Venue +Old Mill Music Hall\n/);
      expect(email.text).toMatch(/Sent by +Marcus Lane\n/);
      expect(email.text).toContain(`Review it in the Studio ${REVIEW_URL}`);
      expect(email.html).toContain(`href="${REVIEW_URL}"`);
      // Sending again for the same gig and editor delivers nothing new.
      expect(email.idempotencyKey).toBe(
        `gig_submitted/${EVENT_ID}/00000000-0000-4000-8100-00000000000${n}`,
      );
    }
  });

  it("says when the venue is new, so the editor publishes it first", async () => {
    db.editors = [editor(3)];
    await emailEditorsAboutGig({ ...NOTICE, venueName: "The Blue Room", newVenue: true });
    expect(db.sent[0].text).toMatch(/Venue +The Blue Room \(new: publish it first\)\n/);
  });

  it("names the sender of an event from a venue's director as the director", async () => {
    db.editors = [editor(3)];
    await emailEditorsAboutGig({ ...NOTICE, fromDirector: true });
    const [email] = db.sent;
    expect(email.subject).toBe("An event is waiting for an editor: The Mavis Crane Band");
    expect(email.text).toContain(
      "Marcus Lane, the director of Old Mill Music Hall, sent an event from My Account.",
    );
    expect(email.text).toMatch(/Sent by +Marcus Lane, the venue's director\n/);
    expect(email.text).toContain(`Review it in the Studio ${REVIEW_URL}`);
  });

  it("skips an editor without an address, and greets one without a first name plainly", async () => {
    db.editors = [
      editor(1, { email: "" }),
      { profile_id: "00000000-0000-4000-8100-000000000002", profiles: null },
      editor(3, { first_name: null }),
    ];
    expect(await emailEditorsAboutGig(NOTICE)).toBe(1);
    expect(db.sent.map((email) => email.to)).toEqual(["editor3@example.com"]);
    expect(db.sent[0].text).toContain("A gig is waiting for an editor\n");
  });

  it("carries on past an email that fails, and logs it without the address", async () => {
    db.editors = [editor(3), editor(7)];
    db.refused.add("editor3@example.com");
    expect(await emailEditorsAboutGig(NOTICE)).toBe(1);
    expect(db.sent.map((email) => email.to)).toEqual(["editor7@example.com"]);

    const logged = vi.mocked(console.error).mock.calls.map((call) => call.join(" "));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(EVENT_ID);
    expect(logged[0]).toContain("00000000-0000-4000-8100-000000000003");
    expect(logged[0]).toContain("HTTP 422");
    expect(logged[0]).not.toContain("editor3@example.com");
  });

  it("sends nothing, and says why, when nobody has the Editor role", async () => {
    expect(await emailEditorsAboutGig(NOTICE)).toBe(0);
    expect(db.sent).toEqual([]);
    expect(String(vi.mocked(console.warn).mock.calls[0])).toContain(EVENT_ID);
  });

  it("logs the problem and sends nothing when the editors can't be read", async () => {
    db.editors = [editor(3)];
    db.readError = { code: "PGRST000", message: "down" };
    await expect(emailEditorsAboutGig(NOTICE)).resolves.toBe(0);
    expect(db.sent).toEqual([]);
    expect(String(vi.mocked(console.error).mock.calls[0])).toContain(
      "reading the editors failed: PGRST000 down",
    );
  });

  it("logs the problem and sends nothing without the site's address for the link", async () => {
    db.editors = [editor(3)];
    delete process.env.SITE_URL;
    await expect(emailEditorsAboutGig(NOTICE)).resolves.toBe(0);
    expect(db.sent).toEqual([]);
    expect(String(vi.mocked(console.error).mock.calls[0])).toContain("SITE_URL");
  });
});
