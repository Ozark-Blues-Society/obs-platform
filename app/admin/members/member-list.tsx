import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/form-fields";
import { Table, type TableColumn } from "@/components/ui/table";
import { Tag, type TagTone } from "@/components/ui/tag";
import { memberPath } from "@/lib/admin/member-payments-state";
import {
  MEMBERSHIP_STATUSES,
  MEMBER_STATUSES,
  MEMBERS_EXPORT_PATH,
  MEMBERS_PATH,
  STATUS_LABELS,
  hasFilters,
  memberDate,
  memberFiltersQuery,
  memberJoinedYear,
  memberLevel,
  memberName,
  type ListedMember,
  type MemberFilters,
  type MemberStatus,
  type MemberTotals,
} from "@/lib/admin/members-state";
import { MEMBERSHIP_LEVELS } from "@/sanity/schemas/options";

// The members screen's parts (backlog A-1), after the concept's Admin → Members
// (docs/design/prototype.html): the totals, the search and filters, and the list. Plain server
// components: the filters are a GET form, so the list, its address and the export link always
// agree, with or without JavaScript.

export const STATUS_TONES: Record<MemberStatus, TagTone> = {
  active: "success",
  expiring: "accent",
  lapsed: "danger",
  none: "muted",
};

/** An empty cell: a dash on screen, "none" for screen readers. */
export function Blank() {
  return (
    <>
      <span aria-hidden="true" className="text-muted">
        —
      </span>
      <span className="sr-only">none</span>
    </>
  );
}

type TotalsRow = MemberTotals["levels"][number] | { level: "all"; counts: MemberTotals["all"] };

/** How many members each level has in each status, and all levels together. */
export function MemberTotalsTable({ totals }: { totals: MemberTotals }) {
  const rows: TotalsRow[] = [...totals.levels, { level: "all", counts: totals.all }];
  const columns: TableColumn<TotalsRow>[] = [
    {
      key: "level",
      header: "Level",
      rowHeader: true,
      cell: ({ level }) =>
        level === "all" ? "All levels" : level === null ? "No level" : memberLevel(level),
    },
    ...MEMBERSHIP_STATUSES.map((status): TableColumn<TotalsRow> => ({
      key: status,
      header: STATUS_LABELS[status],
      numeric: true,
      cell: ({ counts }) => counts[status],
    })),
    { key: "total", header: "Total", numeric: true, cell: ({ counts }) => counts.total },
  ];
  return (
    <section aria-labelledby="member-totals" className="mt-10">
      <h2 id="member-totals">Totals</h2>
      <Table
        caption="Members by level and status"
        columns={columns}
        rows={rows}
        rowKey={({ level }) => level ?? "none"}
        className="mt-4 rounded-card border border-line bg-surface"
      />
      {totals.neverPaid > 0 && (
        <p className="mt-2 text-small text-muted">
          Not counted: {totals.neverPaid} {totals.neverPaid === 1 ? "account" : "accounts"} that
          never paid, such as a volunteer&rsquo;s.
        </p>
      )}
    </section>
  );
}

/**
 * The search and the filters. Sending the form opens the list with them in its address, so a
 * filtered list can be bookmarked or passed on. Keyed by its address, so going back to the full
 * list shows empty fields.
 */
export function MemberFiltersForm({ filters }: { filters: MemberFilters }) {
  return (
    <form
      key={memberFiltersQuery(filters)}
      method="get"
      action={MEMBERS_PATH}
      role="search"
      aria-label="Members"
      className="mt-4 flex flex-wrap items-end gap-3 rounded-card border border-line bg-surface p-4"
    >
      <TextField
        type="search"
        name="q"
        label="Search"
        hint="Part of a name, email address or phone number."
        defaultValue={filters.q}
        maxLength={100}
        className="min-w-[min(13rem,100%)] flex-[2_1_14rem]"
      />
      <SelectField
        name="status"
        label="Status"
        defaultValue={filters.status ?? ""}
        className="flex-[1_1_10rem]"
      >
        <option value="">All statuses</option>
        {MEMBER_STATUSES.map((status) => (
          <option key={status} value={status}>
            {STATUS_LABELS[status]}
          </option>
        ))}
      </SelectField>
      <SelectField
        name="level"
        label="Level"
        defaultValue={filters.level ?? ""}
        className="flex-[1_1_10rem]"
      >
        <option value="">All levels</option>
        {MEMBERSHIP_LEVELS.map(({ value, title }) => (
          <option key={value} value={value}>
            {title}
          </option>
        ))}
      </SelectField>
      <div className="flex items-center gap-4 pb-0.5">
        <button type="submit" className={buttonClasses({ variant: "dark" })}>
          Show members
        </button>
        {hasFilters(filters) && (
          <a href={MEMBERS_PATH} className="text-small font-semibold">
            Show everyone
          </a>
        )}
      </div>
    </form>
  );
}

/** "Showing 12 of 340 members", and the link that downloads them as a CSV file. */
export function MemberCount({
  listed,
  total,
  filters,
}: {
  listed: number;
  total: number;
  filters: MemberFilters;
}) {
  const noun = (count: number) => (count === 1 ? "member" : "members");
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
      <p>
        {listed === total
          ? `Showing all ${total} ${noun(total)}.`
          : `Showing ${listed} of ${total} ${noun(total)}.`}
      </p>
      {listed > 0 && (
        // A plain link: the export runs only when someone asks for it, never on a prefetch.
        <a
          href={`${MEMBERS_EXPORT_PATH}${memberFiltersQuery(filters)}`}
          className={buttonClasses({ variant: "primary", size: "sm" })}
        >
          Export CSV <span className="sr-only">{`of the ${listed} ${noun(listed)} listed`}</span>
        </a>
      )}
    </div>
  );
}

const MEMBER_COLUMNS: readonly TableColumn<ListedMember>[] = [
  {
    key: "name",
    header: "Name",
    rowHeader: true,
    // No prefetch: a long list would fetch every member's page as it scrolls into view.
    cell: (member) => (
      <Link href={memberPath(member.id)} prefetch={false}>
        {memberName(member)}
      </Link>
    ),
  },
  { key: "email", header: "Email", cell: (member) => member.email },
  {
    key: "level",
    header: "Level",
    cell: (member) => (member.level === null ? <Blank /> : memberLevel(member.level)),
  },
  {
    key: "status",
    header: "Status",
    cell: (member) => (
      <Tag tone={STATUS_TONES[member.status]} className="whitespace-nowrap">
        {STATUS_LABELS[member.status]}
      </Tag>
    ),
  },
  {
    key: "expires",
    header: "Expires",
    cell: (member) =>
      member.expiresAt === null ? (
        <Blank />
      ) : (
        <span className="whitespace-nowrap">
          {memberDate(member.expiresAt)}
          {member.autoRenew && <span className="block text-xs text-muted">Renews by itself</span>}
        </span>
      ),
  },
  {
    key: "joined",
    header: "Joined",
    cell: (member) => memberJoinedYear(member.joinedAt) || <Blank />,
  },
];

/** The members the search and filters let through. */
export function MemberTable({
  members,
  filters,
}: {
  members: readonly ListedMember[];
  filters: MemberFilters;
}) {
  return (
    <Table
      caption="Member list"
      hideCaption
      columns={MEMBER_COLUMNS}
      rows={members}
      rowKey={(member) => member.id}
      empty={
        hasFilters(filters)
          ? "No members match. Try a shorter search, or fewer filters."
          : "Nobody has an account yet."
      }
      className="mt-4 rounded-card border border-line bg-surface"
    />
  );
}
