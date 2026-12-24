"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth/user";
import { syncMembersToMailerLite } from "@/lib/mailerlite/on-change";
import { isMembershipLevel } from "@/lib/members/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { getZeffyClient } from "@/lib/zeffy/client";
import { createOfflinePaymentStore } from "@/lib/zeffy/offline-payment-store";
import { duesCents, offlinePaidAt, recordOfflinePayment } from "@/lib/zeffy/offline-payments";
import {
  RECORD_MESSAGES,
  UUID,
  isOfflineKind,
  memberPath,
  readPaidOn,
  recordedMessage,
  zeffyOutcomeMessage,
  type RecordPaymentField,
  type RecordPaymentState,
} from "./member-payments-state";
import { seesMemberList } from "./members";
import { memberName } from "./members-state";

// The members screen's Server Function for recording a check or cash payment (backlog A-1,
// decision 0007). Anyone can call a Server Function, so it checks the session and the role itself:
// administrators and membership managers record payments. Recording runs with the service role,
// after that check: record_offline_payment and record_offline_payment_in_zeffy are for server code
// only (supabase/migrations/20261130073500_offline_payments.sql). The payment is recorded with the
// staff member as recorded_by, the membership extended at once, and the payment written to Zeffy
// (lib/zeffy/offline-payments.ts). No email is sent from here: Zeffy emails the member its
// confirmation once it has the payment (decision 0007).

/** Zeffy's two requests (the membership form, then the payment) stop waiting after this long. */
const ZEFFY_BUDGET_MS = 20_000;

const text = (value: FormDataEntryValue | null) => (typeof value === "string" ? value : "");

/** Records the check or cash payment the member's page sent, and writes it to Zeffy. */
export async function recordPayment(
  _previous: RecordPaymentState,
  formData: FormData,
): Promise<RecordPaymentState> {
  const profileId = formData.get("profileId");
  const requestId = text(formData.get("requestId"));
  const values = {
    kind: text(formData.get("kind")),
    level: text(formData.get("level")),
    paidOn: text(formData.get("paidOn")),
  };
  const problem = (
    field: RecordPaymentField | null,
    message: string,
    nextRequestId = requestId,
  ): RecordPaymentState => ({ status: "error", field, message, values, requestId: nextRequestId });

  // The form always sends these, so someone made the request up.
  if (typeof profileId !== "string" || !UUID.test(profileId)) {
    return problem(null, RECORD_MESSAGES.unavailable);
  }
  const user = await requireUser(memberPath(profileId));
  if (!UUID.test(requestId)) return problem(null, RECORD_MESSAGES.unavailable, randomUUID());

  const { kind, level } = values;
  if (!isOfflineKind(kind)) return problem("kind", RECORD_MESSAGES.kindMissing);
  if (!isMembershipLevel(level)) return problem("level", RECORD_MESSAGES.levelMissing);
  const now = new Date();
  const paid = readPaidOn(values.paidOn, now);
  if ("problem" in paid) return problem("paidOn", paid.problem);

  try {
    if (!(await seesMemberList(user.id))) return problem(null, RECORD_MESSAGES.notStaff);
    const store = createOfflinePaymentStore(createAdminClient());
    const member = await store.member(profileId);
    if (!member) return problem(null, RECORD_MESSAGES.noMember);
    try {
      const outcome = await recordOfflinePayment(
        { requestId, profileId, kind, level, paidOn: paid.paidOn, recordedBy: user.id },
        { store, zeffy: getZeffyClient({ deadline: Date.now() + ZEFFY_BUDGET_MS }) },
      );
      if (outcome.outcome === "no_member") return problem(null, RECORD_MESSAGES.noMember);
      if (outcome.outcome === "already_recorded") {
        // The same form sent again: the payment it recorded stands. A new id for the next one.
        return problem(null, RECORD_MESSAGES.alreadyRecorded, randomUUID());
      }
      // After the answer: the member's MailerLite groups follow the new membership (E-3).
      after(() => syncMembersToMailerLite([profileId]));
      return {
        status: "recorded",
        zeffy: outcome.zeffy.status,
        message: `${recordedMessage({
          kind,
          level,
          amountCents: duesCents(level),
          memberName: memberName(member),
          paidAt: offlinePaidAt(paid.paidOn, now),
          expiresAt: outcome.expiresAt,
        })} ${zeffyOutcomeMessage(outcome.zeffy, level)}`,
        requestId: randomUUID(),
      };
    } finally {
      // The member's page is out of date whatever happened, so show it afresh.
      refresh();
    }
  } catch (cause) {
    console.error(`Recording a check or cash payment for profile ${profileId} failed:`, cause);
    return problem(null, RECORD_MESSAGES.unavailable);
  }
}
