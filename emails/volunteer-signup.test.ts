// @vitest-environment node
// The volunteer sign-up email to the coordinator (backlog P-5; lib/volunteer/signup.ts sends it).
// emails/templates.test.ts checks what every template shares.
import { describe, expect, it } from "vitest";
import { renderEmail } from "./render";
import VolunteerSignupEmail, { type VolunteerSignupEmailProps } from "./volunteer-signup";

const render = (overrides: Partial<VolunteerSignupEmailProps>) =>
  renderEmail(VolunteerSignupEmail, { ...VolunteerSignupEmail.PreviewProps, ...overrides });

/** The text without the invisible characters that keep addresses from becoming links. */
const plain = (text: string) => text.replaceAll(String.fromCodePoint(0x2060), "");

describe("volunteer sign-up", () => {
  it("passes the sign-up on: who, how to reach them, the ways they ticked and their note", async () => {
    const { subject, html, text } = await render({ siteUrl: "https://example.org" });

    expect(subject).toBe("Volunteer sign-up: Jordan Ellis");
    expect(html).toContain("A new volunteer sign-up");
    expect(text).toContain("Jordan Ellis signed up to volunteer through the Society's website.");
    expect(text).toMatch(/Name +Jordan Ellis\n/);
    expect(plain(text)).toMatch(/Email +jordan\.ellis@example\.com\n/);
    expect(text).toMatch(
      /Can help with +Door \/ merch table at shows, Festival setup & teardown\n/,
    );
    expect(text).toContain(
      "They added:\n\nI'm free most Thursday nights, and I have a pickup truck for festival loads.\n",
    );
    expect(text).toContain("reply to this email: your reply goes to the address they gave.");
  });

  it("says replies go to the volunteer, why the coordinator got it, and from which page", async () => {
    const { text } = await render({ siteUrl: "https://example.org" });

    expect(plain(text)).toContain(
      "Replying to this email writes to jordan.ellis@example.com, not to the Society.",
    );
    expect(text).not.toContain("Replies to this email aren't read.");
    expect(text).toContain(
      "Site settings on the Ozark Blues Society website name this address as the volunteer coordinator's. Each sign-up from the volunteer form on https://example.org/about-and-volunteer comes here.",
    );
  });

  it("says anyone can use the form, the address is unchecked, and this is the only copy", async () => {
    const { text } = await render({});

    expect(text).toContain(
      "Anyone can use the form. We haven't checked that this address belongs to Jordan Ellis",
    );
    expect(text).toContain("The website keeps no copy of the sign-up: this email is the only one.");
  });

  it("says when nothing was ticked, and leaves the note out when there's none", async () => {
    const { text } = await render({ helpWith: [], note: " \n " });

    expect(text).toMatch(/Can help with +Nothing ticked\n/);
    expect(text).not.toContain("They added:");
  });

  it("keeps the note's lines apart", async () => {
    const { text } = await render({ note: "Thursdays work.\n\nSo do festival weekends." });

    expect(text).toContain("Thursdays work.\n\nSo do festival weekends.\n");
  });

  it("turns no address in what they typed into a link", async () => {
    const { html, text } = await render({
      name: "Jo, see www.cheap-deals.example",
      email: "jo@example.com",
      helpWith: ["Social media & photography"],
      note: "My photos: https://photos.example.com/jo or mail me at jo@example.com.",
    });

    expect(html).not.toMatch(/href="(?:https?:\/\/photos|mailto:|https?:\/\/www\.cheap)/);
    for (const link of ["https://photos.example.com", "jo@example.com", "www.cheap-deals"]) {
      expect(text).not.toContain(link);
    }
    expect(plain(text)).toContain(
      "My photos: https://photos.example.com/jo or mail me at jo@example.com.",
    );
  });

  it("shows what they typed as text, never as markup", async () => {
    const { html } = await render({ name: "<b>Jo</b>", note: "<script>alert(1)</script>" });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Jo</b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("puts the name on one line in the subject", async () => {
    const { subject } = await render({ name: "  Jo \n Ames " });

    expect(subject).toBe("Volunteer sign-up: Jo Ames");
  });
});
