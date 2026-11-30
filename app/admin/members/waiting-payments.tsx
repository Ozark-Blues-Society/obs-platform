import Link from "next/link";
import { Table, type TableColumn } from "@/components/ui/table";
import type { WaitingPayment } from "@/lib/admin/member-payments";
import {
  PAYMENT_KIND_LABELS,
  memberPath,
  zeffyErrorMessage,
} from "@/lib/admin/member-payments-state";
import { memberDate, memberLevel } from "@/lib/admin/members-state";
import { Blank } from "./member-list";

// The members screen's list of check and cash payments that Zeffy doesn't have yet (backlog A-1,
// decision 0007), and any with two records to sort out. The daily job writes them again.

const COLUMNS: readonly TableColumn<WaitingPayment>[] = [
  {
    key: "member",
    header: "Member",
    rowHeader: true,
    cell: (payment) =>
      payment.profileId ? (
        <Link href={memberPath(payment.profileId)} prefetch={false}>
          {payment.memberName ?? "No name"}
        </Link>
      ) : (
        "A deleted account"
      ),
  },
  { key: "kind", header: "How", cell: (payment) => PAYMENT_KIND_LABELS[payment.kind] },
  {
    key: "paid",
    header: "Paid",
    cell: (payment) => <span className="whitespace-nowrap">{memberDate(payment.paidAt)}</span>,
  },
  {
    key: "level",
    header: "Level",
    cell: (payment) => (payment.level === null ? <Blank /> : memberLevel(payment.level)),
  },
  {
    key: "why",
    header: "Why",
    cell: (payment) => (
      <span className="block min-w-56">{zeffyErrorMessage(payment.zeffyError, payment.level)}</span>
    ),
  },
];

/** Nothing when every check and cash payment is in Zeffy. */
export function WaitingPayments({ payments }: { payments: readonly WaitingPayment[] }) {
  if (payments.length === 0) return null;
  return (
    <section aria-labelledby="not-in-zeffy" className="mt-10">
      <h2 id="not-in-zeffy">Not in Zeffy yet ({payments.length})</h2>
      <p className="mt-2 text-muted">
        Check and cash payments recorded here that Zeffy doesn&rsquo;t have yet. They already count
        for the membership. The website tries again every night.
      </p>
      <Table
        caption="Check and cash payments not in Zeffy yet, oldest first"
        hideCaption
        columns={COLUMNS}
        rows={payments}
        rowKey={(payment) => payment.id}
        className="mt-4 rounded-card border border-line bg-surface"
      />
    </section>
  );
}
