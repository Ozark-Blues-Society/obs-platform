import { eventDateParts, formatSocietyDate } from "@/lib/society-time";
import { loadTicketPrices, onSale, type TicketPrice } from "@/lib/zeffy/ticket-prices";
import { Detail } from "./event-details";

/**
 * The event details' Tickets row (backlog Z-3): the prices of the event's Zeffy ticket sale, read on
 * the server and cached. Nothing when Zeffy isn't connected or fails, or no price is on sale at
 * `now`. Render it in a <Suspense> boundary, so the rest of the page doesn't wait for Zeffy.
 */
export async function TicketPrices({ campaignId, now }: { campaignId: string; now: Date }) {
  const prices = onSale(await loadTicketPrices(campaignId), now);
  return prices.length > 0 ? <TicketPriceList prices={prices} /> : null;
}

/** The Tickets row for these prices, in Zeffy's order. */
export function TicketPriceList({ prices }: { prices: readonly TicketPrice[] }) {
  return (
    <Detail term="Tickets">
      <ul className="grid gap-2">
        {prices.map((price) => {
          const notes = [
            price.description,
            price.addOn && "Add-on, sold with a ticket",
            price.closesAt && `On sale until ${closingTime(price.closesAt)}`,
          ].filter(Boolean);
          return (
            <li key={price.id}>
              <p className="flex flex-wrap justify-between gap-x-3">
                <span>{price.title}</span> <span className="font-semibold">{price.price}</span>
              </p>
              {notes.length > 0 && <p className="text-small text-muted">{notes.join(" · ")}</p>}
            </li>
          );
        })}
      </ul>
    </Detail>
  );
}

/** When an early-bird price stops selling, in Central Time: "Jan 8, 2027, 11:59 PM". */
function closingTime(instant: string): string {
  return `${formatSocietyDate(instant)}, ${eventDateParts(instant).time}`;
}
