// @vitest-environment node
// The email to editors about a gig a member sent (backlog N-2; lib/gigs/editor-notice.ts sends it).
// emails/templates.test.ts checks what every template shares.
import { describe, expect, it } from "vitest";
import GigSubmittedEmail, { type GigSubmittedEmailProps } from "./gig-submitted";
import { renderEmail } from "./render";

const render = (changes: Partial<GigSubmittedEmailProps> = {}) =>
  renderEmail(GigSubmittedEmail, {
    ...GigSubmittedEmail.PreviewProps,
    siteUrl: "https://example.org",
    reviewUrl: "https://example.org/studio/structure/memberSubmissions;gig-1",
    ...changes,
  });

describe("gig submitted", () => {
  it("names the gig, when and where it is and who sent it, with a link to review it", async () => {
    const { subject, html, text } = await render();

    expect(subject).toBe("A gig is waiting for an editor: Delta Night: Mavis Crane Band");
    expect(text).toContain("A gig is waiting for you, Morgan");
    expect(text).toMatch(/Gig +Delta Night: Mavis Crane Band\n/);
    // 8 PM in Central Time on January 29, though it's already the 30th in UTC.
    expect(text).toMatch(/When +Friday, January 29, 2027, 8:00\u00a0PM\n/);
    expect(text).toMatch(/Venue +Old Mill Music Hall\n/);
    expect(text).toMatch(/Sent by +Sam Rivers\n/);
    expect(text).toContain(
      "Review it in the Studio https://example.org/studio/structure/memberSubmissions;gig-1",
    );
    expect(html).toContain('href="https://example.org/studio/structure/memberSubmissions;gig-1"');
    expect(text).toContain("Every editor gets this email.");
  });

  it("asks for a new venue to be published first", async () => {
    const { text } = await render({ venueName: "The Blue Room", newVenue: true });
    expect(text).toMatch(/Venue +The Blue Room \(new: publish it first\)\n/);
  });

  it("says a venue's director sent the event, and that one email stands for all of theirs", async () => {
    const { subject, html, text } = await render({ fromDirector: true });

    expect(subject).toBe("An event is waiting for an editor: Delta Night: Mavis Crane Band");
    expect(text).toContain("An event is waiting for you, Morgan");
    expect(text).toContain("Sam Rivers, the director of Old Mill Music Hall, sent an event");
    expect(text).toMatch(/Event +Delta Night: Mavis Crane Band\n/);
    expect(text).toMatch(/Sent by +Sam Rivers, the venue's director\n/);
    // Editors hear about a sitting of up to 20 events once (backlog V-4).
    expect(text).toMatch(/You won't get another email\s+about their events at this\s+venue until/);
    expect(text).toContain("a venue's director sent an event for the events calendar");
    // It's an event throughout: the only "gig" is in the sample address.
    expect(`${subject} ${text}`.replaceAll(/https?:\S+/g, "")).not.toMatch(/\bgigs?\b/i);
    expect(html).toContain('href="https://example.org/studio/structure/memberSubmissions;gig-1"');
  });

  it("doesn't tell editors to expect more of a member's own gigs", async () => {
    const { text } = await render();
    expect(text).not.toContain("another email");
    expect(text).not.toContain("director");
  });

  it("greets an editor without a first name plainly", async () => {
    const { text } = await render({ firstName: " " });
    expect(text).toContain("A gig is waiting for an editor\n");
    const event = await render({ firstName: " ", fromDirector: true });
    expect(event.text).toContain("An event is waiting for an editor\n");
  });

  it.each([false, true])(
    "shows what the member typed as text: never markup, and no addresses made into links (from the venue's director: %s)",
    async (fromDirector) => {
      const { html, text } = await render({
        gigTitle: "<b>Live</b> at https://evil.example/tickets",
        venueName: "bit.ly/venue",
        memberName: "Sam <sam@example.com>",
        fromDirector,
      });
      expect(html).not.toContain("<b>Live</b>");
      expect(html).toContain("&lt;b&gt;Live&lt;/b&gt;");
      expect(html).not.toContain('href="https://evil.example');
      // An invisible word joiner breaks up each address (emails/_lib/format.ts, unlinkText).
      expect(text).not.toContain("https://evil.example");
      expect(text).not.toContain("bit.ly/venue");
      expect(text).not.toContain("sam@example.com");
    },
  );
});
