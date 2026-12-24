import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ MAILERLITE_API_KEY: undefined as string | undefined }));
vi.mock("@/lib/env/server", () => ({ serverEnv: () => ({ ...env }) }));
const newsletterSignupAction = vi.hoisted(() => vi.fn(() => vi.fn()));
vi.mock("@/lib/newsletter/signup", () => ({ newsletterSignupAction }));

const { NewsletterBox } = await import("./newsletter-box");

beforeEach(() => {
  env.MAILERLITE_API_KEY = undefined;
  newsletterSignupAction.mockClear();
});

describe("NewsletterBox", () => {
  it("shows nothing while MailerLite isn't connected", () => {
    const { container } = render(<NewsletterBox />);
    expect(container).toBeEmptyDOMElement();
    expect(newsletterSignupAction).not.toHaveBeenCalled();
  });

  it("shows the signup box once MAILERLITE_API_KEY is set, with a Server Function made for this page", () => {
    env.MAILERLITE_API_KEY = "a-mailerlite-token";
    render(<NewsletterBox />);
    expect(screen.getByRole("region", { name: "Get the blog in your inbox" })).toBeInTheDocument();
    expect(newsletterSignupAction).toHaveBeenCalledOnce();
  });
});
