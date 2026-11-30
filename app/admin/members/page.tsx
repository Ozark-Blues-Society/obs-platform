import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { listWaitingPayments, type WaitingPayment } from "@/lib/admin/member-payments";
import { listMembers, seesMemberList } from "@/lib/admin/members";
import {
  MEMBERS_PATH,
  filterMembers,
  memberFiltersQuery,
  memberTotals,
  readMemberFilters,
  withStatus,
  type MemberRow,
} from "@/lib/admin/members-state";
import { requireUser } from "@/lib/auth/user";
import { ACCOUNT_PATH } from "@/lib/site/navigation";
import { MemberCount, MemberFiltersForm, MemberTable, MemberTotalsTable } from "./member-list";
import { WaitingPayments } from "./waiting-payments";

export const metadata: Metadata = {
  title: "Members · Ozark Blues Society",
};

type SearchParams = PageProps<"/admin/members">["searchParams"];

// Administrators and membership managers (backlog A-1). The proxy sends visitors to sign in. This
// page checks the role, and so does the CSV export (./export/route.ts); row level security
// enforces it in the database, which shows anyone else their own profile only. The heading and
// intro are the static shell; the rest needs the member, so it streams in at request time.
export default function MembersPage({ searchParams }: PageProps<"/admin/members">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 sm:py-12">
      <h1>Members</h1>
      <p className="mt-4 text-muted">
        Everyone with an account on the website, and their membership. Find people by name, email or
        phone, list them by status or level, and download the list as a spreadsheet file (CSV). Open
        a member&rsquo;s page to see their payments or record a check or cash payment.
      </p>
      <Suspense fallback={<p className="mt-8 text-muted">Loading members…</p>}>
        <Members searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Members({ searchParams }: { searchParams: SearchParams }) {
  const filters = readMemberFilters(await searchParams);
  const user = await requireUser(`${MEMBERS_PATH}${memberFiltersQuery(filters)}`);
  const loaded = await load(user.id);

  if (loaded === "not-staff") {
    return (
      <p className="mt-8">
        Only administrators and membership managers can see the member list. If you need to, ask an
        administrator for the Membership Manager role.{" "}
        <Link href={ACCOUNT_PATH}>Back to My Account</Link>
      </p>
    );
  }
  if (loaded === "unavailable") {
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        The member list can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }

  // The address first, then connection(): Next.js refuses a clock read before the render is at
  // request time, and the address alone isn't enough with partial prefetching.
  await connection();
  const members = withStatus(loaded.members, new Date());
  const listed = filterMembers(members, filters);
  return (
    <>
      <WaitingPayments payments={loaded.waiting} />
      <MemberTotalsTable totals={memberTotals(members)} />
      <section aria-labelledby="member-list" className="mt-12">
        <h2 id="member-list">Find members</h2>
        <MemberFiltersForm filters={filters} />
        <MemberCount listed={listed.length} total={members.length} filters={filters} />
        <MemberTable members={listed} filters={filters} />
      </section>
    </>
  );
}

async function load(
  userId: string,
): Promise<{ members: MemberRow[]; waiting: WaitingPayment[] } | "not-staff" | "unavailable"> {
  try {
    if (!(await seesMemberList(userId))) return "not-staff";
    const [members, waiting] = await Promise.all([listMembers(), listWaitingPayments()]);
    return { members, waiting };
  } catch (cause) {
    console.error("Loading the member list failed:", cause);
    return "unavailable";
  }
}
