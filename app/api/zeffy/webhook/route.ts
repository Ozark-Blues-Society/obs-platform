import { after } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createZeffyEventStore } from "@/lib/zeffy/payment-store";
import { processStoredZeffyEvents } from "@/lib/zeffy/run-events";
import { handleZeffyWebhook } from "@/lib/zeffy/webhook";

// Zeffy's webhook (backlog M-5, decision 0007), set up in Zeffy's dashboard (Settings >
// Integrations) with this address and ZEFFY_WEBHOOK_SECRET. lib/zeffy/webhook.ts checks the
// signature and stores the event; the events are processed after the answer.
export async function POST(request: Request): Promise<Response> {
  return handleZeffyWebhook(request, {
    secret: serverEnv("ZEFFY_WEBHOOK_SECRET").ZEFFY_WEBHOOK_SECRET,
    saveEvent: (event) => createZeffyEventStore(createAdminClient()).save(event),
    afterResponse: (task) => after(task),
    processEvents: processStoredZeffyEvents,
  });
}
