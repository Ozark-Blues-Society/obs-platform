import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FlaggedPayment, ReviewState } from "@/lib/zeffy/review-state";
import { FlaggedPayments } from "./flagged-payments";

const UNMAPPED: FlaggedPayment = {
  id: "6f1f8d0e-3c1a-4c55-9d0b-2a4f6c7e8a90",
  flaggedAt: "2026-11-29T23:41:07.123456+00:00",
  reason: "unmapped_rate",
  zeffyPaymentId: "00000000-0000-4000-8300-030000000001",
  amount: "$30.00",
  paidAt: "2026-11-15T15:30:00+00:00",
  buyer: { name: "Jesse Carter", email: "jesse.carter@example.com" },
  rate: { campaignId: "campaign-1", rateId: "rate-new", title: "Artist" },
  member: null,
  detail: "Its rate (“Artist”) isn't in the level mapping, so no membership changed.",
  receiptUrl: "https://example.com/zeffy/receipts/1",
  canProcessAgain: true,
  appliesToMember: false,
};

const REFUNDED: FlaggedPayment = {
  ...UNMAPPED,
  id: "0b5c5a4e-8f43-4a5e-a1d8-8e6c34d0c1f2",
  reason: "refunded",
  buyer: { name: null, email: null },
  member: { name: "Marcus Lane", email: "marcus.lane@example.com" },
  detail: "Refunded in full in Zeffy. It never changed a membership.",
  receiptUrl: null,
  canProcessAgain: false,
};

function answering(state: ReviewState) {
  return vi.fn(async (): Promise<ReviewState> => state);
}

const cardOf = (heading: string) =>
  screen.getByRole("heading", { name: heading }).closest("li") as HTMLElement;

describe("FlaggedPayments", () => {
  it("shows each payment's reason, details and links to Zeffy", () => {
    render(<FlaggedPayments payments={[UNMAPPED, REFUNDED]} mappings={[]} action={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "Waiting for review (2)" })).toBeVisible();
    const unmapped = cardOf("Jesse Carter — $30.00");
    expect(unmapped).toHaveTextContent("Rate not in the level mapping");
    expect(unmapped).toHaveTextContent("Flagged Nov 29, 2026");
    expect(unmapped).toHaveTextContent("Buyer’s emailjesse.carter@example.com");
    expect(unmapped).toHaveTextContent("RateArtist (rate id rate-new)");
    expect(unmapped).toHaveTextContent("MemberNone");
    expect(within(unmapped).getByRole("link", { name: "The receipt in Zeffy" })).toHaveAttribute(
      "href",
      "https://example.com/zeffy/receipts/1",
    );
    expect(within(unmapped).getByRole("link", { name: "sign in to Zeffy" })).toHaveAttribute(
      "href",
      "https://www.zeffy.com/login",
    );

    const refunded = cardOf("A buyer with no name — $30.00");
    expect(refunded).toHaveTextContent("Refunded in full in Zeffy. It never changed a membership.");
    expect(refunded).toHaveTextContent("MemberMarcus Lane (marcus.lane@example.com)");
    expect(within(refunded).queryByRole("link", { name: "The receipt in Zeffy" })).toBeNull();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("offers an administrator the unmapped rate's level, suggested from its name", () => {
    render(<FlaggedPayments payments={[UNMAPPED, REFUNDED]} mappings={[]} action={vi.fn()} />);

    const unmapped = cardOf("Jesse Carter — $30.00");
    expect(within(unmapped).getByLabelText("Level for the “Artist” rate")).toHaveValue("artist");
    expect(
      within(unmapped).getByRole("button", { name: "Add the rate and apply the payment" }),
    ).toHaveAccessibleDescription("Jesse Carter — $30.00");
    // Mapping the rate processes the payment, so there's no separate button for it.
    expect(within(unmapped).queryByRole("button", { name: "Process again" })).toBeNull();
    // A refund can only be closed.
    expect(
      within(cardOf("A buyer with no name — $30.00"))
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Mark resolved", "Dismiss"]);
  });

  it("offers a membership manager Process again on an unmapped rate, after an administrator maps it", () => {
    render(<FlaggedPayments payments={[UNMAPPED]} mappings={null} action={vi.fn()} />);

    const unmapped = cardOf("Jesse Carter — $30.00");
    expect(within(unmapped).queryByLabelText(/Level for/)).toBeNull();
    expect(unmapped).toHaveTextContent(
      "An administrator adds the “Artist” rate to the level mapping first. Then select Process again.",
    );
    expect(
      within(unmapped)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Process again", "Mark resolved", "Dismiss"]);
  });

  it("offers an administrator Process again once the rate is in the mapping", () => {
    const mappings = [{ campaignId: "campaign-1", rateId: "rate-new", level: "artist" as const }];
    render(<FlaggedPayments payments={[UNMAPPED]} mappings={mappings} action={vi.fn()} />);

    const unmapped = cardOf("Jesse Carter — $30.00");
    expect(within(unmapped).queryByLabelText(/Level for/)).toBeNull();
    expect(unmapped).toHaveTextContent(
      "The “Artist” rate is in the level mapping now, as Artist. Select Process again to apply the payment.",
    );
    expect(
      within(unmapped)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Process again", "Mark resolved", "Dismiss"]);
  });

  it("offers to apply a payment under a member's former address to that member", async () => {
    const former: FlaggedPayment = {
      ...UNMAPPED,
      reason: "unmatched",
      member: { name: "Jesse Carter", email: "jesse.new@example.com" },
      detail:
        "The buyer paid with an email address the member below used to sign in with, before they changed it, so the website made no account for it.",
      appliesToMember: true,
    };
    const action = answering({ status: "done", message: "Applied Jesse Carter's payment." });
    render(<FlaggedPayments payments={[former]} mappings={[]} action={action} />);

    const card = cardOf("Jesse Carter — $30.00");
    expect(card).toHaveTextContent("No single member to match");
    expect(card).toHaveTextContent("MemberJesse Carter (jesse.new@example.com)");
    expect(within(card).queryByLabelText(/Level for/)).toBeNull();
    expect(
      within(card)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Apply to this member", "Mark resolved", "Dismiss"]);
    const apply = within(card).getByRole("button", { name: "Apply to this member" });
    expect(apply).toHaveAccessibleDescription("Jesse Carter — $30.00");

    fireEvent.click(apply);

    expect(await screen.findByText("Applied Jesse Carter's payment.")).toBeVisible();
    const [, sent] = action.mock.calls[0] as unknown as [ReviewState, FormData];
    // The same request as Process again: the server reads the flag's member itself.
    expect(Object.fromEntries(sent)).toEqual({
      paymentId: former.id,
      flaggedAt: former.flaggedAt,
      intent: "process",
    });
  });

  it("sends the pressed button with the payment and the flag it showed", async () => {
    const action = answering({ status: "done", message: "Applied Jesse Carter's payment." });
    render(<FlaggedPayments payments={[UNMAPPED]} mappings={[]} action={action} />);

    const unmapped = cardOf("Jesse Carter — $30.00");
    fireEvent.change(within(unmapped).getByLabelText("Level for the “Artist” rate"), {
      target: { value: "individual" },
    });
    fireEvent.click(
      within(unmapped).getByRole("button", { name: "Add the rate and apply the payment" }),
    );

    expect(await screen.findByText("Applied Jesse Carter's payment.")).toBeVisible();
    const [, sent] = action.mock.calls[0] as unknown as [ReviewState, FormData];
    expect(Object.fromEntries(sent)).toEqual({
      paymentId: UNMAPPED.id,
      flaggedAt: UNMAPPED.flaggedAt,
      level: "individual",
      intent: "map",
    });
    // The payment usually leaves the list, so focus goes to its heading, above the outcome.
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Waiting for review (1)" })).toHaveFocus(),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Applied Jesse Carter's payment.");
  });

  it("explains a refusal", async () => {
    const message = "Someone else has already closed that flag.";
    render(
      <FlaggedPayments
        payments={[REFUNDED]}
        mappings={null}
        action={answering({ status: "error", message })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says when nothing is waiting", () => {
    render(<FlaggedPayments payments={[]} mappings={[]} action={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Waiting for review (0)" })).toBeVisible();
    expect(screen.getByText(/^Nothing is waiting for review\./)).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
