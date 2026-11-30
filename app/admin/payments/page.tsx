import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/user";
import { ACCOUNT_PATH } from "@/lib/site/navigation";
import { listFlaggedPayments, listLevelMappings, reviewAccess } from "@/lib/zeffy/review";
import { addLevelMapping, reviewPayment, updateLevelMapping } from "@/lib/zeffy/review-actions";
import {
  PAYMENT_REVIEW_PATH,
  type FlaggedPayment,
  type LevelMapping,
} from "@/lib/zeffy/review-state";
import { FlaggedPayments } from "./flagged-payments";
import { LevelMappings } from "./level-mappings";

export const metadata: Metadata = {
  title: "Payment review · Ozark Blues Society",
};

// Administrators and membership managers (backlog M-5, decision 0007). The proxy sends visitors to
// sign in. This page checks the role, and so does each Server Function
// (lib/zeffy/review-actions.ts); row level security enforces it in the database. Only
// administrators see and change the level mapping. The heading and intro are the static shell; the
// rest needs the member, so it streams in at request time.
export default function PaymentReviewPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 sm:py-12">
      <h1>Payment review</h1>
      <p className="mt-4 text-muted">
        Membership payments come in from Zeffy, and the website applies them by itself. The ones it
        can&rsquo;t apply, and refunds and lost disputes, wait here for a person to decide.
      </p>
      <Suspense fallback={<p className="mt-8 text-muted">Loading payments…</p>}>
        <Review />
      </Suspense>
    </main>
  );
}

async function Review() {
  const user = await requireUser(PAYMENT_REVIEW_PATH);
  const loaded = await load(user.id);

  if (loaded === "not-staff") {
    return (
      <p className="mt-8">
        Only administrators and membership managers can review payments. If you need to, ask an
        administrator for the Membership Manager role.{" "}
        <Link href={ACCOUNT_PATH}>Back to My Account</Link>
      </p>
    );
  }
  if (loaded === "unavailable") {
    return (
      <p role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-4">
        The payments can&rsquo;t be shown right now. Please try again in a few minutes.
      </p>
    );
  }
  return (
    <>
      <FlaggedPayments
        payments={loaded.payments}
        mappings={loaded.mappings}
        action={reviewPayment}
      />
      {loaded.mappings ? (
        <LevelMappings
          mappings={loaded.mappings}
          add={addLevelMapping}
          update={updateLevelMapping}
        />
      ) : (
        <section aria-labelledby="level-mapping" className="mt-12">
          <h2 id="level-mapping">Level mapping</h2>
          <p className="mt-2 text-muted">
            Administrators keep the level mapping: which membership level each rate of the Zeffy
            membership form buys.
          </p>
        </section>
      )}
    </>
  );
}

async function load(
  userId: string,
): Promise<
  { payments: FlaggedPayment[]; mappings: LevelMapping[] | null } | "not-staff" | "unavailable"
> {
  try {
    const access = await reviewAccess(userId);
    if (!access.reviewsPayments) return "not-staff";
    const [payments, mappings] = await Promise.all([
      listFlaggedPayments(),
      access.editsMapping ? listLevelMappings() : null,
    ]);
    return { payments, mappings };
  } catch (cause) {
    console.error("Loading the payment review list failed:", cause);
    return "unavailable";
  }
}
