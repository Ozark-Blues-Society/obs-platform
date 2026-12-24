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
// decision 0007), which the daily job writes again, and the list of those Zeffy has that the
// website has two records of, for a person to sort out. Each heading counts its own list.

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
];

const WHY_COLUMN: TableColumn<WaitingPayment> = {
  key: "why",
  header: "Why",
  cell: (payment) => (
    <span className="block min-w-56">{zeffyErrorMessage(payment.zeffyError, payment.level)}</span>
  ),
};

/** Nothing when Zeffy has every check and cash payment, each recorded once on the website. */
export function WaitingPayments({ payments }: { payments: readonly WaitingPayment[] }) {
  const notInZeffy = payments.filter((payment) => !payment.inZeffy);
  // The rest are in Zeffy, with two records here (zeffy_error 'conflict'): listed so they're seen.
  const twoRecords = payments.filter((payment) => payment.inZeffy);
  return (
    <>
      {notInZeffy.length > 0 && (
        <section aria-labelledby="not-in-zeffy" className="mt-10">
          <h2 id="not-in-zeffy">Not in Zeffy yet ({notInZeffy.length})</h2>
          <p className="mt-2 text-muted">
            Check and cash payments recorded here that Zeffy doesn&rsquo;t have yet. They already
            count for the membership. The website tries again every night.
          </p>
          <Table
            caption="Check and cash payments not in Zeffy yet, oldest first"
            hideCaption
            columns={[...COLUMNS, WHY_COLUMN]}
            rows={notInZeffy}
            rowKey={(payment) => payment.id}
            className="mt-4 rounded-card border border-line bg-surface"
          />
        </section>
      )}
      {twoRecords.length > 0 && (
        <section aria-labelledby="two-records" className="mt-10">
          <h2 id="two-records">Two records ({twoRecords.length})</h2>
          <p className="mt-2 text-muted">
            Zeffy has these check and cash payments, but the website has two records of each. Please
            tell the website&rsquo;s technical contact.
          </p>
          <Table
            caption="Check and cash payments with two records, oldest first"
            hideCaption
            columns={COLUMNS}
            rows={twoRecords}
            rowKey={(payment) => payment.id}
            className="mt-4 rounded-card border border-line bg-surface"
          />
        </section>
      )}
    </>
  );
}
