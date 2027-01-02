// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BOARD_BENEFITS } from "@/sanity/schemas/board-benefits";
import { renderEmail } from "./render";
import WelcomeEmail, { type WelcomeEmailProps } from "./welcome";

const props = WelcomeEmail.PreviewProps;
const renderWelcome = (overrides: Partial<WelcomeEmailProps> = {}) =>
  renderEmail(WelcomeEmail, { ...props, ...overrides });

describe("welcome email", () => {
  it("previews with the benefits an Artist member gets from the board's table", () => {
    // The sender passes the rows of the site settings' benefits table for the member's level.
    const bandRows = BOARD_BENEFITS.filter((row) => row.levels.includes("artist"));
    expect(props.level).toBe("artist");
    expect(props.benefits).toEqual(bandRows.map((row) => row.benefit));
  });

  it("welcomes the member by name, with their level and membership dates", async () => {
    const { subject, html, text } = await renderWelcome();

    expect(subject).toBe("Welcome to the Ozark Blues Society");
    for (const version of [html, text]) {
      expect(version).toContain("Welcome to the Society, Jordan!");
      expect(version).toContain("Your membership is active.");
    }
    expect(text).toMatch(/Membership +Artist\n/);
    expect(text).toMatch(/Member until +November 26, 2027\n/);
    expect(text).not.toContain("Renews automatically");
  });

  it("lists what the member's level includes", async () => {
    const { text } = await renderWelcome();

    expect(text).toContain("What your membership includes");
    for (const benefit of props.benefits) expect(text).toContain(` * ${benefit}\n`);
  });

  it("tells an Artist that their listing is public, and where to fill it in or opt out", async () => {
    const { text } = await renderWelcome();

    expect(text).toContain(
      "Our Artist Directory is public: anyone can see your listing, members or not, with the contact details you put in it. It shows once you've filled it in on My Account, where you can also change it or opt out at any time.",
    );
    expect(text).not.toContain("leave you out");
  });

  it("tells an Artist who said no when they paid that they're not in the directory", async () => {
    const { text } = await renderWelcome({ optedOut: true });

    expect(text).toContain(
      "You asked us to leave you out of our public Artist Directory, so you're not in it. If you change your mind, opt back in on My Account, and fill in your listing there.",
    );
    expect(text).not.toContain("anyone can see your listing");
  });

  it("says nothing about the Artist Directory at the other levels", async () => {
    for (const level of ["individual", "sponsor"] as const) {
      const { text } = await renderWelcome({ level, benefits: [] });
      expect(text).not.toContain("Artist Directory");
    }
  });

  it("leaves the list out when there are no benefits to show", async () => {
    const { html } = await renderWelcome({ benefits: [] });

    expect(html).not.toContain("What your membership includes");
    expect(html).not.toContain("<ul");
  });

  it("links to My Account and explains how to sign in", async () => {
    const { html, text } = await renderWelcome({ siteUrl: "https://example.org" });

    expect(html).toContain('href="https://example.org/account"');
    expect(text).toContain("Go to My Account https://example.org/account");
    expect(text).toContain("we'll email you a sign-in link");
  });

  it("says when an auto-renewing membership renews", async () => {
    const { text } = await renderWelcome({ autoRenew: true });

    expect(text).toMatch(/Renews automatically on +November 26, 2027\n/);
    expect(text).not.toContain("Member until");
  });

  it("greets members without a first name", async () => {
    for (const firstName of [null, "", "  "]) {
      const { html, text } = await renderWelcome({ firstName });

      expect(text).toContain("Welcome to the Society!");
      expect(html).not.toMatch(/Society, *!/);
    }
  });

  it("shows member-supplied text as text, never as markup", async () => {
    const { html } = await renderWelcome({
      firstName: '<img src=x onerror="alert(1)">',
      benefits: ["<b>Bold</b> & more"],
    });

    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("&lt;b&gt;Bold&lt;/b&gt; &amp; more");
  });

  it("opens My Account, where the member signs in, when there's no sign-in link", async () => {
    const { html, text } = await renderWelcome();

    expect(html).toContain('href="http://localhost:3000/account"');
    expect(text).toContain("Go to My Account");
    expect(text).toContain("we'll email you a sign-in link");
  });

  it("signs the member in with the Zeffy webhook's one-time link, and says how long it works", async () => {
    const signInUrl =
      "https://example.org/auth/confirm?token_hash=sample-hash&type=email&next=%2Faccount";
    const { html, text } = await renderWelcome({ signInUrl });

    expect(html).toContain(`href="${signInUrl.replaceAll("&", "&amp;")}"`);
    expect(html).not.toContain('href="http://localhost:3000/account"');
    expect(text).toContain("Sign in to My Account");
    expect(text).toContain("The button signs you in once, within an hour of this email.");
    expect(text).toContain("we'll email you a new link");
  });
});
