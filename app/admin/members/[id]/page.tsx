import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { cache, Suspense } from "react";
import { NOT_FOUND_TITLE } from "@/components/layout/not-found-content";
import { recordPayment } from "@/lib/admin/member-payment-actions";
import { getMemberWithPayments, type MemberPayment } from "@/lib/admin/member-payments";
import { UUID, memberPath, paidOnRange } from "@/lib/admin/member-payments-state";
import { seesMemberList } from "@/lib/admin/members";
import { MEMBERS_PATH, memberName, memberStatus, type MemberRow } from "@/lib/admin/members-state";
import { requireUser } from "@/lib/auth/user";
import { ACCOUNT_PATH } from "@/lib/site/navigation";
import { MemberSummary, PaymentTable } from "./member-details";
import { RecordPaymentForm } from "./record-payment-form";

// A member's page on the members screen (backlog A-1): their details, their payments, and the form
// that records a check or cash payment. Administrators and membership managers, like the list: the
// proxy sends visitors to sign in, this page checks the role, and so does the form's Server
// Function (lib/admin/member-payment-actions.ts); row level security enforces it in the database.

// One read per request, shared by the metadata and the page. Null when the address is no member's
// (an id that can't be one, or no such member): the page is then the admin's 404 page
// (app/admin/not-found.tsx), and the tab says so too. Staff without the role get "not-staff"
// before any member is read, so neither the page nor its title tells them whether one exists.
const loadMember = cache(async (id: string) => {
  const user = await requireUser(memberPath(id));
  if (!UUID.test(id)) return null;
  return load(user.id, id);
});

export async function generateMetadata({
  params,
}: PageProps<"/admin/members/[id]">): Promise<Metadata> {
  const loaded = await loadMember((await params).id);
  return { title: loaded === null ? NOT_FOUND_TITLE : "Member · Ozark Blues Society" };
}

export default function MemberPage({ params }: PageProps<"/admin/members/[id]">) {
  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 sm:py-12">
      <p>
        <Link href={MEMBERS_PATH} className="text-sm">
          Back to the member list
        </Link>
      </p>
      <Suspense fallback={<p className="mt-8 text-muted">Loading the member…</p>}>
        <Member params={params} />
      </Suspense>
    </div>
  );
}

async function Member({ params }: Pick<PageProps<"/admin/members/[id]">, "params">) {
  const loaded = await loadMember((await params).id);

  if (loaded === "not-staff") {
    return (
      <>
        <h1 className="mt-4">Member</h1>
        <p className="mt-8">
          Only administrators and membership managers can see members&rsquo; pages. If you need to,
          ask an administrator for the Membership Manager role.{" "}
          <Link href={ACCOUNT_PATH}>Back to My Account</Link>
        </p>
      </>
    );
  }
  if (loaded === "unavailable") {
    return (
      <>
        <h1 className="mt-4">Member</h1>
        <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
          This member can&rsquo;t be shown right now. Please try again in a few minutes.
        </p>
      </>
    );
  }
  if (loaded === null) notFound();

  // The clock and a new request id only at request time: Next.js refuses both while prerendering.
  await connection();
  const now = new Date();
  const { member, payments } = loaded;
  return (
    <>
      {/* Members type their names: a long one wraps instead of widening the page. */}
      <h1 className="mt-4 wrap-break-word">{memberName(member)}</h1>
      <MemberSummary member={{ ...member, status: memberStatus(member.expiresAt, now) }} />
      <section aria-labelledby="record-payment" className="mt-10">
        <h2 id="record-payment">Record a check or cash payment</h2>
        <p className="mt-2 text-muted">
          The membership is extended at once: a year from when it ends, or from the day they paid if
          it has ended already. The website also adds the payment to Zeffy, and Zeffy emails the
          member its confirmation.
        </p>
        <RecordPaymentForm
          action={recordPayment}
          profileId={member.id}
          requestId={randomUUID()}
          defaultLevel={member.level ?? "individual"}
          paidOnRange={paidOnRange(now)}
        />
      </section>
      <section aria-labelledby="payments" className="mt-12">
        <h2 id="payments">Payments</h2>
        <PaymentTable payments={payments} />
      </section>
    </>
  );
}

async function load(
  userId: string,
  profileId: string,
): Promise<{ member: MemberRow; payments: MemberPayment[] } | null | "not-staff" | "unavailable"> {
  try {
    if (!(await seesMemberList(userId))) return "not-staff";
    return await getMemberWithPayments(profileId);
  } catch (cause) {
    // Next.js's own signals (the request's prerender ending while a read waits) aren't failures.
    unstable_rethrow(cause);
    console.error(`Loading the page of member ${profileId} failed:`, cause);
    return "unavailable";
  }
}
