"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  POLL_INTERVAL_MS,
  POLL_TIMEOUT_MS,
  clearBaseline,
  parseMembershipStatus,
  readBaseline,
  recordedMembership,
  tabStorage,
  type ConfirmedMembership,
  type MembershipStatus,
} from "@/lib/join/thanks";
import { formatMembershipDate, levelTitle } from "@/lib/members/membership";
import { ACCOUNT_PATH } from "@/lib/site/navigation";

/** Where the page asks for the signed-in member's own status (app/api/membership/status). */
export const STATUS_PATH = "/api/membership/status";

type CheckState =
  | { kind: "checking" }
  | { kind: "confirmed"; membership: ConfirmedMembership }
  | { kind: "timed-out" };

/**
 * The signed-in member's half of /join/thanks (backlog M-4): it asks for the member's own status
 * every few seconds, shows the membership as soon as the payment webhook (M-5) records it, and
 * after about a minute says the confirmation will come by email.
 *
 * It compares with the membership as the Join page found it (saved in the tab, see saveBaseline),
 * so a payment recorded before Zeffy brought the member back shows at once, and a renewal counts
 * once the end date moves on. Without that, it compares with `atLoad`, the membership when this
 * page opened.
 *
 * Everything it says is in one `role="status"` region that stays in the page, so screen readers
 * announce each change without moving focus, and the links around it stay where they were.
 *
 * The check runs once per visit. A refresh of the page (Sanity Live refreshes it when editors
 * publish, and every 30 seconds after a "goaway") passes a new `atLoad`, which must neither start
 * the minute again nor take back a confirmation. So it keeps the first `atLoad` it got, and it stops
 * for good once it has confirmed or given up. Render it with `key={memberId}`, so that someone else
 * signing in starts a new check.
 */
export function MembershipCheck({
  memberId,
  atLoad,
}: {
  /** The signed-in member's id, which the saved membership must match. */
  memberId: string;
  atLoad: MembershipStatus;
}) {
  const [state, setState] = useState<CheckState>({ kind: "checking" });
  const [atFirstLoad] = useState(atLoad);
  const checking = state.kind === "checking";

  useEffect(() => {
    if (!checking) return;
    let stopped = false;
    let next: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      stopped = true;
      clearTimeout(next);
      clearTimeout(deadline);
    };
    const deadline = setTimeout(() => {
      stop();
      setState({ kind: "timed-out" });
    }, POLL_TIMEOUT_MS);
    const confirm = (membership: ConfirmedMembership) => {
      stop();
      clearBaseline(tabStorage());
      setState({ kind: "confirmed", membership });
    };
    const before = readBaseline(tabStorage(), memberId, new Date()) ?? atFirstLoad;

    async function check() {
      try {
        const response = await fetch(STATUS_PATH, { cache: "no-store" });
        if (stopped) return;
        if (response.status === 401) {
          // Signed out in another tab: only the email can tell them now.
          stop();
          setState({ kind: "timed-out" });
          return;
        }
        const now = response.ok ? parseMembershipStatus(await response.json()) : null;
        if (stopped) return;
        const membership = now && recordedMembership(before, now, new Date());
        if (membership) {
          confirm(membership);
          return;
        }
      } catch {
        // Offline for a moment, or the server didn't answer: ask again next time.
      }
      if (!stopped) next = setTimeout(check, POLL_INTERVAL_MS);
    }

    // Recorded already, between the Join page and this one?
    const already = recordedMembership(before, atFirstLoad, new Date());
    next = already ? setTimeout(() => confirm(already), 0) : setTimeout(check, POLL_INTERVAL_MS);
    return stop;
  }, [memberId, atFirstLoad, checking]);

  return (
    <div role="status" className="mt-6">
      <StatusMessage state={state} />
    </div>
  );
}

function StatusMessage({ state }: { state: CheckState }) {
  switch (state.kind) {
    case "checking":
      return (
        <p className="text-lg">
          Thanks! We&rsquo;re checking for your payment. This page updates by itself, usually within
          a minute.
        </p>
      );
    case "confirmed":
      return (
        <>
          <h2 className="text-h3">Your membership is confirmed</h2>
          <p className="mt-2 text-lg">
            Your {levelTitle(state.membership.level)} membership runs until{" "}
            {formatMembershipDate(state.membership.expiresAt)}. Your member perks are on{" "}
            <Link href={ACCOUNT_PATH}>My Account</Link>.
          </p>
        </>
      );
    case "timed-out":
      return <EmailFallback />;
  }
}

/** What visitors see at once, and members after the check gives up. */
export function EmailFallback() {
  return (
    <>
      <h2 className="text-h3">We&rsquo;ll email you as soon as it&rsquo;s confirmed.</h2>
      <p className="mt-2">
        Payments can take a few minutes to come through. Once yours has, the email says so, and your
        membership shows on My Account.
      </p>
    </>
  );
}
