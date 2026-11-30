import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TicketPrice } from "@/lib/zeffy/ticket-prices";
import { TicketPriceList, TicketPrices } from "./ticket-prices";

const loaded = vi.hoisted(() => ({ prices: [] as TicketPrice[], asked: [] as string[] }));
vi.mock("@/lib/zeffy/ticket-prices", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/zeffy/ticket-prices")>()),
  loadTicketPrices: async (campaignId: string) => {
    loaded.asked.push(campaignId);
    return loaded.prices;
  },
}));

const price = (changes: Partial<TicketPrice>): TicketPrice => ({
  id: "rate-1",
  title: "General admission",
  price: "$20",
  description: null,
  addOn: false,
  closesAt: null,
  ...changes,
});

// 11:59 PM on Friday, January 8, 2027 in Central Time.
const CLOSES = "2027-01-09T05:59:00.000Z";

/** The Tickets row in the details' list, as EventDetails renders it. */
const renderRow = (row: React.ReactNode) => render(<dl>{row}</dl>);

describe("TicketPriceList", () => {
  it("lists each price under Tickets, with its note, add-on and closing time", () => {
    renderRow(
      <TicketPriceList
        prices={[
          price({ description: "Includes one drink" }),
          price({ id: "rate-2", title: "Early bird", price: "$15", closesAt: CLOSES }),
          price({ id: "rate-3", title: "Parking pass", price: "$5", addOn: true }),
        ]}
      />,
    );
    const definition = screen.getByRole("definition");
    expect(screen.getByRole("term")).toHaveTextContent("Tickets");
    const items = within(definition).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "General admission $20Includes one drink",
      "Early bird $15On sale until Jan 8, 2027, 11:59\u00a0PM",
      "Parking pass $5Add-on, sold with a ticket",
    ]);
  });
});

describe("TicketPrices", () => {
  it("shows the prices still on sale, read on the server", async () => {
    loaded.prices = [
      price({ title: "Early bird", closesAt: CLOSES }),
      price({ id: "rate-2", title: "At the door" }),
    ];
    renderRow(await TicketPrices({ campaignId: "c-1", now: new Date("2027-01-10T00:00:00Z") }));
    expect(loaded.asked).toEqual(["c-1"]);
    expect(
      screen.getAllByRole("listitem").map((item) => item.firstElementChild?.textContent),
    ).toEqual(["At the door $20"]);
  });

  it("shows nothing when there's no price, or none still on sale", async () => {
    loaded.prices = [];
    expect(await TicketPrices({ campaignId: "c-1", now: new Date() })).toBeNull();
    loaded.prices = [price({ closesAt: CLOSES })];
    expect(
      await TicketPrices({ campaignId: "c-1", now: new Date("2027-01-10T00:00:00Z") }),
    ).toBeNull();
  });
});
