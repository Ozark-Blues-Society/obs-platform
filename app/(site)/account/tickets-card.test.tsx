import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MyTicket } from "@/lib/zeffy/my-tickets";

// The loader reads the session and asks Zeffy (lib/zeffy/my-tickets.test.ts tests it).
const mocks = vi.hoisted(() => ({ loadMyTickets: vi.fn() }));
vi.mock("@/lib/zeffy/my-tickets", () => ({ loadMyTickets: mocks.loadMyTickets }));

const { MyTickets, TICKETS_CANT_SHOW, TicketsCard } = await import("./tickets-card");

// 9:30 PM on November 24, 2026 in Central Time, already the 25th in UTC.
const BOUGHT = "2026-11-25T03:30:00.000Z";

const concert: MyTicket = {
  id: "00000000-0000-4000-8300-030000000005",
  title: "Winter Blues Weekend",
  boughtAt: BOUGHT,
  tickets: [
    { title: "General admission", quantity: 2 },
    { title: "VIP", quantity: 1 },
  ],
  pending: false,
  refund: null,
  receiptUrl: "https://www.zeffy.com/en-US/receipts/5",
};

const card = () => screen.getByRole("region", { name: "My tickets" });

/** Each purchase in the list: its heading, and the text of its tickets list. */
function purchases() {
  const [list] = within(card()).getAllByRole("list");
  return within(list)
    .getAllByRole("heading", { level: 3 })
    .map((heading) => {
      const item = heading.closest("li")!;
      const tickets = within(item).getByRole("list", { name: "Tickets" });
      return [
        heading.textContent,
        within(tickets)
          .getAllByRole("listitem")
          .map((each) => each.textContent),
      ];
    });
}

describe("TicketsCard", () => {
  it("lists each purchase with its ticket sale, the day bought, its tickets and Zeffy's receipt", () => {
    render(<TicketsCard result={{ status: "ok", tickets: [concert] }} />);

    expect(purchases()).toEqual([["Winter Blues Weekend", ["2 × General admission", "1 × VIP"]]]);
    // The day it was bought in the Society's time zone.
    expect(within(card()).getByText(/^Bought/)).toHaveTextContent("Bought Nov 24, 2026");
    expect(within(card()).getByText("Nov 24, 2026")).toHaveAttribute("datetime", BOUGHT);
    const receipt = within(card()).getByRole("link", {
      name: "Zeffy receipt for Winter Blues Weekend, bought Nov 24, 2026",
    });
    expect(receipt).toHaveAttribute("href", concert.receiptUrl);
    // Same tab, as the site's other links to Zeffy.
    expect(receipt).not.toHaveAttribute("target");
  });

  it("links no receipt when Zeffy has none, and lists purchases in the order given", () => {
    const later = { ...concert, id: "later", title: "Spring Jam", receiptUrl: null };
    render(<TicketsCard result={{ status: "ok", tickets: [later, concert] }} />);

    expect(purchases().map(([title]) => title)).toEqual(["Spring Jam", "Winter Blues Weekend"]);
    expect(
      within(card())
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Zeffy receipt for Winter Blues Weekend, bought Nov 24, 2026"]);
  });

  it("marks a pending payment and a refund", () => {
    const tickets: MyTicket[] = [
      { ...concert, id: "pending", title: "Pending sale", pending: true },
      { ...concert, id: "refunded", title: "Refunded sale", refund: "full" },
      { ...concert, id: "partly", title: "Partly refunded sale", refund: "partial" },
    ];
    render(<TicketsCard result={{ status: "ok", tickets }} />);

    const tagsOf = (title: string) => {
      const item = within(card()).getByRole("heading", { name: title }).closest("li")!;
      return [...item.querySelectorAll(".uppercase")].map((tag) => tag.textContent);
    };
    expect(tagsOf("Pending sale")).toEqual(["Payment pending"]);
    expect(tagsOf("Refunded sale")).toEqual(["Refunded"]);
    expect(tagsOf("Partly refunded sale")).toEqual(["Partly refunded"]);
  });

  it("says so when the member has bought no tickets with their address", () => {
    render(<TicketsCard result={{ status: "ok", tickets: [] }} />);

    expect(card()).toHaveTextContent("You haven’t bought any tickets on Zeffy yet.");
    expect(card()).toHaveTextContent(
      "Tickets show here when you buy them on Zeffy, the service that sells our tickets, with the email address you sign in with.",
    );
    expect(within(card()).queryAllByRole("listitem")).toEqual([]);
  });

  it("says the tickets can't be shown right now when Zeffy failed", () => {
    render(<TicketsCard result={{ status: "failed" }} />);

    expect(within(card()).getByRole("alert")).toHaveTextContent(TICKETS_CANT_SHOW);
    expect(within(card()).queryAllByRole("list")).toEqual([]);
  });
});

describe("MyTickets", () => {
  it("shows the signed-in member's tickets from the loader", async () => {
    mocks.loadMyTickets.mockResolvedValue({ status: "ok", tickets: [concert] });
    render(await MyTickets());

    expect(purchases()).toEqual([["Winter Blues Weekend", ["2 × General admission", "1 × VIP"]]]);
    expect(mocks.loadMyTickets).toHaveBeenCalledWith();
  });

  it("says the tickets can't be shown when Zeffy failed", async () => {
    mocks.loadMyTickets.mockResolvedValue({ status: "failed" });
    render(await MyTickets());

    expect(within(card()).getByRole("alert")).toHaveTextContent(TICKETS_CANT_SHOW);
  });

  it("shows nothing while Zeffy isn't connected", async () => {
    mocks.loadMyTickets.mockResolvedValue({ status: "not-connected" });
    const { container } = render(await MyTickets());

    expect(container).toBeEmptyDOMElement();
  });
});
