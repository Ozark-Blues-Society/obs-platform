// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { OutgoingEmail } from "@/lib/email/send";
import type { WelcomeEmail } from "./payments";
import { createWelcomeSender, type WelcomeOptions } from "./welcome";

const WELCOME: WelcomeEmail = {
  zeffyPaymentId: "00000000-0000-4000-8300-030000000001",
  email: "jesse.carter@example.com",
  firstName: "Jesse",
  level: "individual",
  expiresAt: "2027-11-20T17:30:00+00:00",
  autoRenew: true,
  optedOut: false,
};
const LINK = "https://example.org/auth/confirm?token_hash=abc&type=email&next=%2Faccount";

function setup(overrides: Partial<WelcomeOptions> = {}) {
  const sent: OutgoingEmail[] = [];
  const options: WelcomeOptions = {
    send: async (email) => {
      sent.push(email);
      return { id: "email-1" };
    },
    siteUrl: "https://example.org",
    benefits: vi.fn(async () => ["Post in the classifieds", "Monthly newsletter"]),
    signInLink: vi.fn(async () => LINK),
    ...overrides,
  };
  return { sent, options, sendWelcome: createWelcomeSender(options) };
}

describe("createWelcomeSender", () => {
  it("sends the welcome email with the level's benefits and a one-time sign-in link", async () => {
    const { sent, options, sendWelcome } = setup();
    await sendWelcome(WELCOME);

    expect(options.benefits).toHaveBeenCalledWith("individual");
    expect(options.signInLink).toHaveBeenCalledWith("jesse.carter@example.com");
    expect(sent).toHaveLength(1);
    const [email] = sent;
    expect(email.to).toBe("jesse.carter@example.com");
    expect(email.subject).toBe("Welcome to the Ozark Blues Society");
    // A webhook retry within 24 hours isn't delivered twice (Resend's idempotency keys).
    expect(email.idempotencyKey).toBe(`welcome/${WELCOME.zeffyPaymentId}`);
    expect(email.html).toContain(`href="${LINK.replaceAll("&", "&amp;")}"`);
    expect(email.text).toContain("Welcome to the Society, Jesse!");
    expect(email.text).toMatch(/Renews automatically on +November 20, 2027\n/);
    expect(email.text).toContain(" * Monthly newsletter\n");
  });

  it("tells an Artist where they stand in the Artist Directory", async () => {
    const { sent, sendWelcome } = setup();
    await sendWelcome({ ...WELCOME, level: "artist" });
    await sendWelcome({ ...WELCOME, level: "artist", optedOut: true });
    expect(sent[0].text).toContain("It shows once you've filled it in on My Account");
    expect(sent[1].text).toContain("You asked us to leave you out of our public Artist Directory");
  });

  it("still sends it, with the My Account button, when no sign-in link can be made", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { sent, sendWelcome } = setup({
      signInLink: async () => {
        throw new Error("Making a sign-in link: 500 unexpected_failure");
      },
    });
    await sendWelcome(WELCOME);

    expect(sent[0].html).toContain('href="https://example.org/account"');
    expect(sent[0].text).toContain("Go to My Account");
    expect(errors).toHaveBeenCalledWith(
      `No sign-in link for the welcome email of payment ${WELCOME.zeffyPaymentId}:`,
      "Making a sign-in link: 500 unexpected_failure",
    );
    errors.mockRestore();
  });

  it("still sends it, without the list, when the benefits can't be read", async () => {
    const { sent, sendWelcome } = setup({
      benefits: async () => {
        throw new Error("Sanity is down");
      },
    });
    await sendWelcome(WELCOME);
    expect(sent[0].text).not.toContain("What your membership includes");
  });

  it("fails when the email isn't sent, so the payment's event is tried again", async () => {
    const { sendWelcome } = setup({
      send: async () => {
        throw new Error("Mailpit didn't take the email (HTTP 500)");
      },
    });
    await expect(sendWelcome(WELCOME)).rejects.toThrow("Mailpit didn't take the email");
  });
});
