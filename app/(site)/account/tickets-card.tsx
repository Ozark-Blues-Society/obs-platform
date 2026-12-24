import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import { formatSocietyDate } from "@/lib/society-time";
import { loadMyTickets, type MyTicket, type MyTicketsResult } from "@/lib/zeffy/my-tickets";

/** What the card says when Zeffy can't be asked right now. */
export const TICKETS_CANT_SHOW =
  "Your tickets can't be shown right now. Please try again in a few minutes.";

/**
 * My tickets on My Account (backlog Z-5): the tickets the signed-in member bought on Zeffy, or
 * nothing while Zeffy isn't connected. It waits on Zeffy, so the page gives it its own <Suspense>
 * boundary.
 */
export async function MyTickets() {
  const result = await loadMyTickets();
  return result.status === "not-connected" ? null : <TicketsCard result={result} />;
}

/**
 * The list of the tickets the member bought on Zeffy: each ticket sale's title, when they bought
 * it, the tickets, a pending payment or a refund, and Zeffy's receipt.
 */
export function TicketsCard({
  result,
}: {
  result: Exclude<MyTicketsResult, { status: "not-connected" }>;
}) {
  return (
    <Card as="section" aria-labelledby="tickets-heading" className="mt-8 p-5.5">
      <p className="text-eyebrow text-accent-dark uppercase">Tickets</p>
      <h2 id="tickets-heading" className="mt-1.5 text-h3">
        My tickets
      </h2>
      {result.status === "failed" ? (
        <p role="alert" className="mt-3">
          {TICKETS_CANT_SHOW}
        </p>
      ) : result.tickets.length === 0 ? (
        <p className="mt-3">You haven&rsquo;t bought any tickets on Zeffy yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {result.tickets.map((ticket) => (
            <Purchase key={ticket.id} ticket={ticket} />
          ))}
        </ul>
      )}
      <p className="mt-3 border-t border-line pt-4 text-sm text-muted">
        Tickets show here when you buy them on Zeffy, the service that sells our tickets, with the
        email address you sign in with.
      </p>
    </Card>
  );
}

function Purchase({ ticket }: { ticket: MyTicket }) {
  const bought = formatSocietyDate(ticket.boughtAt);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-lg wrap-anywhere">{ticket.title}</h3>
        {(ticket.pending || ticket.refund) && (
          <span className="flex flex-wrap gap-2">
            {ticket.pending && <Tag tone="accent">Payment pending</Tag>}
            {ticket.refund && (
              <Tag tone="muted">{ticket.refund === "full" ? "Refunded" : "Partly refunded"}</Tag>
            )}
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">
        Bought <time dateTime={ticket.boughtAt}>{bought}</time>
      </p>
      <ul className="mt-1.5" aria-label="Tickets">
        {ticket.tickets.map(({ title, quantity }) => (
          <li key={title} className="wrap-anywhere">
            {quantity} &times; {title}
          </li>
        ))}
      </ul>
      {ticket.receiptUrl && (
        <p className="mt-1.5 text-sm">
          {/* The same tab, like the site's other links to Zeffy. */}
          <a href={ticket.receiptUrl}>
            Zeffy receipt{" "}
            <span className="sr-only">
              for {ticket.title}, bought {bought}
            </span>
          </a>
        </p>
      )}
    </li>
  );
}
