import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buttonClasses } from "@/components/ui/button";
import type { MembershipStanding } from "@/lib/members/membership";
import { ZEFFY_MANAGE_PAYMENT_URL } from "@/lib/zeffy/manage-payment";
import type { MemberPerks } from "@/sanity/content/member-perks";
import { MembershipCard } from "./membership-card";
import { PerksCard } from "./perks-card";

// 6 PM on March 14, 2027 in Central Time.
const EXPIRES = "2027-03-15T00:00:00Z";
const JOINED = "2019-03-15T00:00:00Z";

const active = (changes: Partial<Extract<MembershipStanding, { kind: "active" }>> = {}) =>
  ({
    kind: "active",
    level: "sponsor",
    expiresAt: EXPIRES,
    autoRenew: false,
    endsSoon: false,
    ...changes,
  }) as const;
const LAPSED: MembershipStanding = {
  kind: "lapsed",
  level: "artist",
  expiresAt: EXPIRES,
  autoRenew: false,
};
/** Ended while on auto-renew: the renewal payment hasn't come through. */
const RENEWAL_NOT_PAID: MembershipStanding = { ...LAPSED, autoRenew: true };
const NONE: MembershipStanding = { kind: "none" };

/** Each term in the card's definition list with its definition, as the page reads them. */
function facts(): [string, string][] {
  const card = screen.getByRole("region", { name: /member|membership/i });
  return within(card)
    .queryAllByRole("term")
    .map((term) => [term.textContent ?? "", term.nextElementSibling?.textContent ?? ""]);
}

/** The card's paragraphs, and the names of its links, in order. */
const paragraphs = () => screen.getAllByRole("paragraph").map((each) => each.textContent);
const links = () => screen.queryAllByRole("link").map((link) => link.textContent);
/** The classes of a card's main button, and of its other one. */
const DARK = buttonClasses({ variant: "dark", size: "sm" });
const GHOST = buttonClasses({ variant: "ghost", size: "sm" });

const MANAGE = "Manage payment or auto-renew on Zeffy";
const SIGN_IN_HINT =
  "On Zeffy, the service that takes our payments, sign in with the email address you paid with.";
const AUTO_RENEW_NOTE =
  "To have your membership renew by itself each year, renew online and leave auto-renew on.";
const IN_REVIEW =
  "We have your membership payment and are checking it, so you don’t need to pay again.";

describe("MembershipCard", () => {
  it("shows an active membership's level, status, renewal date and auto-renew", () => {
    render(<MembershipCard membership={active()} joinedAt={JOINED} paidOnline />);

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Sponsor member");
    expect(facts()).toEqual([
      ["Level", "Sponsor"],
      ["Status", "Active"],
      ["Renewal date", "March 14, 2027"],
      ["Auto-renew", "Off"],
      ["Member since", "2019"],
    ]);
  });

  it("links a member who paid on Zeffy to its sign-in page, in the same tab, and says which address to sign in with", () => {
    render(<MembershipCard membership={active()} joinedAt={JOINED} paidOnline />);

    const manage = screen.getByRole("link", { name: MANAGE });
    expect(manage).toHaveAttribute("href", "https://www.zeffy.com/login");
    expect(manage).not.toHaveAttribute("target");
    expect(links()).toEqual([MANAGE]);
    expect(screen.getByText(SIGN_IN_HINT)).toBeVisible();
    expect(screen.queryByText(AUTO_RENEW_NOTE)).toBeNull();
  });

  it("links a member on auto-renew to Zeffy to manage it, with nothing else to do", () => {
    render(
      <MembershipCard membership={active({ autoRenew: true })} joinedAt={JOINED} paidOnline />,
    );

    expect(facts()).toContainEqual(["Auto-renew", "On"]);
    expect(facts()).toContainEqual(["Status", "Active"]);
    expect(links()).toEqual([MANAGE]);
    expect(screen.queryByText(AUTO_RENEW_NOTE)).toBeNull();
  });

  it("links a member on auto-renew to Zeffy even when their latest payment wasn't online", () => {
    // Auto-renew only ever comes from a Zeffy payment, so its plan is on Zeffy to stop.
    render(
      <MembershipCard
        membership={active({ autoRenew: true })}
        joinedAt={JOINED}
        paidOnline={false}
      />,
    );
    expect(links()).toEqual([MANAGE]);
  });

  it("gives a member who paid by check, cash or the import no link, only how to get auto-renew", () => {
    render(<MembershipCard membership={active()} joinedAt={JOINED} paidOnline={false} />);

    expect(facts()).toContainEqual(["Auto-renew", "Off"]);
    expect(links()).toEqual([]);
    expect(screen.getByText(AUTO_RENEW_NOTE)).toBeVisible();
    expect(screen.queryByText(SIGN_IN_HINT)).toBeNull();
  });

  it("asks a member whose membership ends soon to renew", () => {
    render(
      <MembershipCard membership={active({ endsSoon: true })} joinedAt={null} paidOnline={false} />,
    );

    expect(facts()).toEqual([
      ["Level", "Sponsor"],
      ["Status", "Expiring soon"],
      ["Renewal date", "March 14, 2027"],
      ["Auto-renew", "Off"],
    ]);
    expect(screen.getByText("Renew by March 14, 2027 to keep your member perks.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Renew now" })).toHaveAttribute("href", "/join");
    expect(links()).toEqual(["Renew now"]);
    expect(screen.getByText(AUTO_RENEW_NOTE)).toBeVisible();
  });

  it("asks a member who paid on Zeffy to renew first when it ends soon, then links to Zeffy", () => {
    render(<MembershipCard membership={active({ endsSoon: true })} joinedAt={null} paidOnline />);
    expect(links()).toEqual(["Renew now", MANAGE]);
  });

  it("says when a lapsed membership ended, and offers renewal", () => {
    render(<MembershipCard membership={LAPSED} joinedAt={JOINED} paidOnline={false} />);

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Your membership has ended",
    );
    expect(facts()).toEqual([
      ["Level", "Artist"],
      ["Status", "Ended"],
      ["Ended on", "March 14, 2027"],
    ]);
    expect(screen.getByRole("link", { name: "Renew your membership" })).toHaveAttribute(
      "href",
      "/join",
    );
    expect(links()).toEqual(["Renew your membership"]);
    expect(screen.queryByText(AUTO_RENEW_NOTE)).toBeNull();
  });

  it("still links a lapsed member who paid on Zeffy there, after the offer to renew", () => {
    // Not on auto-renew, or not any more: Zeffy isn't trying to take a payment.
    render(<MembershipCard membership={LAPSED} joinedAt={JOINED} paidOnline />);
    expect(links()).toEqual(["Renew your membership", MANAGE]);
    expect(screen.getByRole("link", { name: MANAGE })).toHaveClass(GHOST, { exact: true });
    expect(screen.getByText(SIGN_IN_HINT)).toBeVisible();
  });

  // Their latest payment may be a check: auto-renew alone says that Zeffy has a plan for them.
  it.each([{ paidOnline: true }, { paidOnline: false }])(
    "sends a member whose auto-renewal hasn't been paid to Zeffy first (paidOnline $paidOnline)",
    ({ paidOnline }) => {
      render(
        <MembershipCard membership={RENEWAL_NOT_PAID} joinedAt={JOINED} paidOnline={paidOnline} />,
      );

      expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
        "Your membership has ended",
      );
      expect(facts()).toEqual([
        ["Level", "Artist"],
        ["Status", "Ended"],
        ["Ended on", "March 14, 2027"],
      ]);
      const card = screen.getByRole("region", { name: "Your membership has ended" });
      expect(card).toHaveTextContent(
        "Your membership was set to renew by itself, but the renewal payment hasn’t come through. Update your card on Zeffy, and Zeffy tries the payment again.",
      );
      // Zeffy's link comes first and looks like the thing to do. Renewing here starts a second
      // membership while Zeffy is still trying, so it comes last, for a renewal Zeffy has cancelled.
      expect(links()).toEqual([MANAGE, "Renew your membership"]);
      const manage = screen.getByRole("link", { name: MANAGE });
      expect(manage).toHaveAttribute("href", ZEFFY_MANAGE_PAYMENT_URL);
      expect(manage).toHaveClass(DARK, { exact: true });
      expect(screen.getByText(SIGN_IN_HINT)).toBeVisible();
      expect(card).toHaveTextContent(
        /If Zeffy has already cancelled the renewal, renew here instead\.Renew your membership$/,
      );
      const renew = screen.getByRole("link", { name: "Renew your membership" });
      expect(renew).toHaveAttribute("href", "/join");
      expect(renew).toHaveClass(GHOST, { exact: true });
      // Not the offer that everyone else's card makes.
      expect(card).not.toHaveTextContent("Renew to get your member perks");
      expect(card).not.toHaveTextContent(AUTO_RENEW_NOTE);
    },
  );

  it("invites someone who isn't a member yet to join", () => {
    render(<MembershipCard membership={NONE} joinedAt={null} paidOnline={false} />);

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Not a member yet");
    expect(screen.queryAllByRole("term")).toEqual([]);
    expect(screen.getByRole("link", { name: "Join the Society" })).toHaveAttribute("href", "/join");
    expect(links()).toEqual(["Join the Society"]);
    expect(screen.queryByText(AUTO_RENEW_NOTE)).toBeNull();
  });

  // Whatever the card would ask them to pay for, it says this instead. The link to Zeffy stays, as on
  // an active member's card, but nothing asks them to use it.
  it.each<[string, MembershipStanding, boolean, boolean]>([
    ["has ended", LAPSED, false, false],
    ["has ended, paid online before", LAPSED, true, true],
    ["has ended on auto-renew", RENEWAL_NOT_PAID, false, true],
    ["ends soon", active({ endsSoon: true }), false, false],
    ["ends soon, paid online before", active({ endsSoon: true }), true, true],
  ])(
    "asks for nothing while a payment is checked: the membership %s",
    (_, membership, paidOnline, manage) => {
      render(
        <MembershipCard
          membership={membership}
          joinedAt={null}
          paidOnline={paidOnline}
          paymentInReview
        />,
      );

      expect(paragraphs()).toEqual([
        "Membership",
        `${IN_REVIEW} Your new renewal date will show here once that’s done.`,
        ...(manage ? [SIGN_IN_HINT] : []),
      ]);
      expect(links()).toEqual(manage ? [MANAGE] : []);
      for (const link of screen.queryAllByRole("link")) {
        expect(link).toHaveClass(GHOST, { exact: true });
      }
    },
  );

  it("asks someone who isn't a member yet for nothing while their first payment is checked", () => {
    render(<MembershipCard membership={NONE} joinedAt={null} paidOnline={false} paymentInReview />);

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Not a member yet");
    expect(paragraphs()).toEqual([
      "Membership",
      `${IN_REVIEW} Your membership will show here once that’s done.`,
    ]);
    expect(links()).toEqual([]);
  });

  it.each([
    ["renews by itself", active({ autoRenew: true }), true],
    ["has more than 30 days left", active(), false],
  ])("stays as it is when no payment is due: the membership %s", (_, membership, paidOnline) => {
    const card = { membership, joinedAt: JOINED, paidOnline };
    expect(renderToStaticMarkup(<MembershipCard {...card} paymentInReview />)).toBe(
      renderToStaticMarkup(<MembershipCard {...card} />),
    );
  });
});

const PERKS: MemberPerks = {
  level: "sponsor",
  benefits: [
    { key: "classifieds", text: "Post in the classifieds" },
    { key: "sponsor-discount", text: "10% off paid Society events and other paid items" },
  ],
  perkCodes: [
    {
      key: "member",
      label: "Member discount code",
      code: "BLUES-MBR-26",
      details: "15% off Society merchandise (not bulk orders).",
    },
    { key: "sponsor", label: "Sponsor discount code", code: "BLUES-SPN-26" },
  ],
};

describe("PerksCard", () => {
  it("shows each perk code with what it's for, then the level's benefits", () => {
    render(<PerksCard membership={active()} perks={PERKS} />);

    const card = screen.getByRole("region", { name: "Member perks" });
    const codes = within(card)
      .getAllByRole("term")
      .map((term) => term.textContent);
    expect(codes).toEqual(["Member discount code", "Sponsor discount code"]);
    expect(
      within(card)
        .getAllByRole("definition")
        .map((each) => each.textContent),
    ).toEqual(["BLUES-MBR-26", "15% off Society merchandise (not bulk orders).", "BLUES-SPN-26"]);
    expect(
      within(card).getByRole("heading", { name: "Your Sponsor membership includes" }),
    ).toBeVisible();
    expect(
      within(card)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Post in the classifieds", "10% off paid Society events and other paid items"]);
  });

  it("tells a lapsed member their perks come back when they renew", () => {
    render(<PerksCard membership={LAPSED} perks={{ level: null, benefits: [], perkCodes: [] }} />);
    expect(
      screen.getByText("Your perk codes and member benefits come back when you renew."),
    ).toBeVisible();
    expect(screen.queryAllByRole("term")).toEqual([]);
  });

  it.each([LAPSED, NONE])(
    "asks for nothing while a payment is checked: a membership that's $kind",
    (membership) => {
      const perks: MemberPerks = { level: null, benefits: [], perkCodes: [] };
      render(<PerksCard membership={membership} perks={perks} paymentInReview />);
      expect(paragraphs()).toEqual([
        "Your perks",
        "Your perk codes and member benefits will appear here once we’ve checked your payment.",
      ]);
    },
  );

  it("keeps an active member's perks while their renewal is checked", () => {
    render(<PerksCard membership={active({ endsSoon: true })} perks={PERKS} paymentInReview />);
    expect(screen.getAllByRole("term")).toHaveLength(2);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("tells someone who hasn't joined that perks come with membership", () => {
    render(<PerksCard membership={NONE} perks={{ level: null, benefits: [], perkCodes: [] }} />);
    expect(
      screen.getByText("Your perk codes and member benefits will appear here once you join."),
    ).toBeVisible();
  });

  it("says so when the perks couldn't be loaded", () => {
    render(
      <PerksCard
        membership={active()}
        perks={{ level: "sponsor", benefits: [], perkCodes: [], unavailable: true }}
      />,
    );
    expect(
      screen.getByText("Your perks can’t be shown right now. Please try again in a few minutes."),
    ).toBeVisible();
  });

  it("says perks are coming when editors haven't added any yet", () => {
    render(
      <PerksCard membership={active()} perks={{ level: "sponsor", benefits: [], perkCodes: [] }} />,
    );
    expect(screen.getByText("Your perks will appear here soon.")).toBeVisible();
  });
});
