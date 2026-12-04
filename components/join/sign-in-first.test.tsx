import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MyMembership } from "@/lib/account/my-account";
import { SignedInNote, SignInFirst } from "./sign-in-first";

// Noon on December 4, 2026 in Central Time.
const NOW = new Date("2026-12-04T18:00:00Z");
// 6 PM on these days in Central Time.
const ENDED = "2026-12-02T00:00:00Z"; // December 1, 2026
const ENDS_SOON = "2026-12-20T00:00:00Z"; // December 19, 2026
const ENDS_LATER = "2027-03-15T00:00:00Z"; // March 14, 2027

/** The box for a signed-in member with this membership: its paragraphs, and its links. */
function note(membership: Partial<MyMembership>) {
  render(
    <SignedInNote
      membership={{
        memberId: "00000000-0000-4000-8100-000000000001",
        email: "lee@example.com",
        level: "band",
        expiresAt: ENDED,
        autoRenew: false,
        ...membership,
      }}
    />,
  );
  const box = screen.getByRole("region", { name: "You’re signed in" });
  return {
    paragraphs: within(box)
      .getAllByRole("paragraph")
      .map((paragraph) => paragraph.textContent),
    links: within(box).queryAllByRole("link"),
  };
}

const PAY_WITH = "Pay with the same email you sign in with: lee@example.com.";

describe("SignedInNote", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
  });

  it("sends a lapsed member on auto-renew to Zeffy first, by way of My Account", () => {
    const { paragraphs, links } = note({ autoRenew: true });
    // Not "failed": it says this from the moment the membership ends, when Zeffy may not have tried
    // the payment yet.
    expect(paragraphs).toEqual([
      PAY_WITH,
      "Your Band membership ended on December 1, 2026. It was set to renew by itself, but the renewal payment hasn’t come through. Update your card on Zeffy first, with the link on My Account, and Zeffy tries the payment again. Choose a level below only if Zeffy has already cancelled the renewal.",
    ]);
    expect(links.map((link) => link.textContent)).toEqual(["My Account"]);
    expect(links[0]).toHaveAttribute("href", "/account");
  });

  it("sends them there even when the level is missing", () => {
    const { paragraphs, links } = note({ level: null, autoRenew: true });
    expect(paragraphs[1]).toMatch(
      /^Your membership ended on December 1, 2026\. It was set to renew by itself, /,
    );
    expect(links.map((link) => link.textContent)).toEqual(["My Account"]);
  });

  // Nothing but the box's text: no link, and no word of Zeffy.
  it.each<[string, Partial<MyMembership>, string]>([
    [
      "asks a lapsed member who isn't on auto-renew to choose a level",
      {},
      "Your Band membership ended on December 1, 2026. Choose a level below to renew it.",
    ],
    [
      "asks them without naming a level when it's missing",
      { level: null },
      "Your membership ended on December 1, 2026. Choose a level below to renew it.",
    ],
    [
      "asks someone who never was a member to join",
      { level: null, expiresAt: null },
      "Choose a level below to join.",
    ],
    [
      "asks a member whose membership ends soon to renew",
      { expiresAt: ENDS_SOON },
      "Your Band membership ends on December 19, 2026. Renew below to keep your member perks.",
    ],
    [
      "says until when any other membership runs",
      { level: "sponsor", expiresAt: ENDS_LATER },
      "Your Sponsor membership runs until March 14, 2027.",
    ],
    [
      "tells a member on auto-renew that there's nothing to pay while it's active",
      { expiresAt: ENDS_SOON, autoRenew: true },
      "Your Band membership renews by itself on December 19, 2026, so there’s nothing to pay now.",
    ],
  ])("%s", (_, membership, line) => {
    const { paragraphs, links } = note(membership);
    expect(paragraphs).toEqual([PAY_WITH, line]);
    expect(links).toEqual([]);
  });
});

describe("SignInFirst", () => {
  it("asks a visitor to sign in first, and to pay with the same email", () => {
    render(<SignInFirst />);
    const box = screen.getByRole("region", { name: "Sign in first" });
    expect(box).toHaveTextContent("Pay with the same email you sign in with.");
    const links = within(box).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Sign in"]);
    expect(links[0]).toHaveAttribute("href", "/sign-in?next=%2Fjoin");
  });
});
