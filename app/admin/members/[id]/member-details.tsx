import Link from "next/link";
import { Table, type TableColumn } from "@/components/ui/table";
import { Tag } from "@/components/ui/tag";
import type { MemberPayment } from "@/lib/admin/member-payments";
import {
  PAYMENT_KIND_LABELS,
  formatCents,
  zeffyErrorMessage,
} from "@/lib/admin/member-payments-state";
import {
  STATUS_LABELS,
  memberDate,
  memberJoinedYear,
  memberLevel,
  type ListedMember,
} from "@/lib/admin/members-state";
import { PAYMENT_REVIEW_PATH } from "@/lib/zeffy/review-state";
import { Blank, STATUS_TONES } from "../member-list";

// A member's page on the members screen (backlog A-1): their details and their payments.

/** The member's contact details and membership. */
export function MemberSummary({ member }: { member: ListedMember }) {
  const term = "mt-2 font-semibold first:mt-0 sm:mt-0";
  return (
    <dl className="mt-6 grid gap-x-6 rounded-card border border-line bg-surface p-4 text-sm sm:grid-cols-[auto_1fr] sm:gap-y-2">
      <dt className={term}>Email</dt>
      <dd className="break-all">{member.email}</dd>
      <dt className={term}>Phone</dt>
      <dd>{member.phone ?? <Blank />}</dd>
      <dt className={term}>Level</dt>
      <dd>{member.level === null ? <Blank /> : memberLevel(member.level)}</dd>
      <dt className={term}>Status</dt>
      <dd>
        <Tag tone={STATUS_TONES[member.status]}>{STATUS_LABELS[member.status]}</Tag>
      </dd>
      <dt className={term}>Membership until</dt>
      <dd>
        {member.expiresAt === null ? (
          <Blank />
        ) : (
          <>
            {memberDate(member.expiresAt)}
            {member.autoRenew && <span className="text-muted"> (renews by itself)</span>}
          </>
        )}
      </dd>
      <dt className={term}>Joined</dt>
      <dd>{memberJoinedYear(member.joinedAt) || <Blank />}</dd>
    </dl>
  );
}

/** Whether Zeffy has the payment, and why not when it doesn't. */
function ZeffyCell({ payment }: { payment: MemberPayment }) {
  const reason = (text: string) => <span className="mt-1 block min-w-56 text-xs">{text}</span>;
  if (payment.flagged) {
    return (
      <>
        <Tag tone="accent" className="whitespace-nowrap">
          Waiting for review
        </Tag>
        <Link href={PAYMENT_REVIEW_PATH} className="mt-1 block text-xs">
          Payment review
        </Link>
      </>
    );
  }
  if (payment.kind === "import") return <Blank />;
  if (payment.kind !== "zeffy" && !payment.inZeffy) {
    return (
      <>
        <Tag tone="accent" className="whitespace-nowrap">
          Not in Zeffy yet
        </Tag>
        {reason(zeffyErrorMessage(payment.zeffyError, payment.level))}
      </>
    );
  }
  if (payment.kind !== "zeffy" && payment.zeffyError === "conflict") {
    return (
      <>
        <Tag tone="danger" className="whitespace-nowrap">
          Two records
        </Tag>
        {reason(zeffyErrorMessage(payment.zeffyError, payment.level))}
      </>
    );
  }
  return (
    <Tag tone="success" className="whitespace-nowrap">
      In Zeffy
    </Tag>
  );
}

const PAYMENT_COLUMNS: readonly TableColumn<MemberPayment>[] = [
  {
    key: "paid",
    header: "Paid",
    rowHeader: true,
    cell: (payment) => <span className="whitespace-nowrap">{memberDate(payment.paidAt)}</span>,
  },
  { key: "kind", header: "How", cell: (payment) => PAYMENT_KIND_LABELS[payment.kind] },
  {
    key: "amount",
    header: "Amount",
    numeric: true,
    cell: (payment) => formatCents(payment.amountCents, payment.currency),
  },
  {
    key: "level",
    header: "Level",
    cell: (payment) => (payment.level === null ? <Blank /> : memberLevel(payment.level)),
  },
  {
    key: "until",
    header: "Membership until",
    cell: (payment) =>
      payment.periodEnd === null ? (
        <Blank />
      ) : (
        <span className="whitespace-nowrap">{memberDate(payment.periodEnd)}</span>
      ),
  },
  { key: "zeffy", header: "Zeffy", cell: (payment) => <ZeffyCell payment={payment} /> },
  { key: "recorded", header: "Recorded by", cell: (payment) => payment.recordedBy ?? <Blank /> },
];

/** The member's payments, newest first. */
export function PaymentTable({ payments }: { payments: readonly MemberPayment[] }) {
  return (
    <>
      <p className="mt-2 text-small text-muted">Newest first.</p>
      <Table
        caption="Payments, newest first"
        hideCaption
        columns={PAYMENT_COLUMNS}
        rows={payments}
        rowKey={(payment) => payment.id}
        empty="No payments yet."
        className="mt-4 rounded-card border border-line bg-surface"
      />
    </>
  );
}
