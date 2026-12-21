import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
// Types only: sanity/site-chrome.ts itself loads Sanity's server-side client.
import type { FooterSettings, SiteChrome } from "@/sanity/site-chrome";
import { SocietyEmail } from "./society-email";

// Site settings are read on the server: <WithSiteChrome> hands over the ones each test sets.
const mocks = vi.hoisted(() => ({
  isDraftMode: false,
  footer: {} as FooterSettings,
  withSiteChrome: vi.fn(),
}));
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: mocks.isDraftMode }) }));
vi.mock("@/components/layout/with-site-chrome", () => ({
  WithSiteChrome: (props: {
    isDraftMode: boolean;
    render: (chrome: SiteChrome) => React.ReactNode;
  }) => {
    mocks.withSiteChrome(props.isDraftMode);
    return props.render({ menu: [], footer: mocks.footer });
  },
}));

const renderSentence = async () => render(<p>by email to {await SocietyEmail()}.</p>);

describe("SocietyEmail", () => {
  beforeEach(() => {
    mocks.isDraftMode = false;
    mocks.footer = { socialLinks: [] };
    mocks.withSiteChrome.mockClear();
  });

  it("links the email address from Site settings", async () => {
    mocks.footer.email = { text: "info@example.org", href: "mailto:info@example.org" };
    const { container } = await renderSentence();

    expect(container).toHaveTextContent("by email to info@example.org.");
    expect(screen.getByRole("link", { name: "info@example.org" })).toHaveAttribute(
      "href",
      "mailto:info@example.org",
    );
  });

  it("points to the contact page while Site settings have no email address", async () => {
    const { container } = await renderSentence();

    expect(container).toHaveTextContent("by email to the address on our contact page.");
    expect(screen.getByRole("link", { name: "contact page" })).toHaveAttribute("href", "/contact");
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it("shows the draft settings in a preview only", async () => {
    await renderSentence();
    expect(mocks.withSiteChrome).toHaveBeenLastCalledWith(false);

    mocks.isDraftMode = true;
    await renderSentence();
    expect(mocks.withSiteChrome).toHaveBeenLastCalledWith(true);
  });
});
