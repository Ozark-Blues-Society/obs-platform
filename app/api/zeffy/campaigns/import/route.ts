import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/user";
import { readSupabaseConfig } from "@/lib/supabase/config";
import type { TicketSalesImportList } from "@/lib/zeffy/ticket-sale-import";
import type { TicketSalesError, TicketSalesProblem } from "@/lib/zeffy/ticket-sale-link";
import { seesTicketSales, ticketSales } from "@/lib/zeffy/ticket-sales";

// The Society's ticket sales on Zeffy, all at once and with their descriptions, for the Content
// Studio's Import from Zeffy tool (backlog Z-2, sanity/components/zeffy-import-tool.tsx). The tool
// leaves out the ones an event links to and makes draft events of the ones an editor picks, with
// the editor's own Sanity sign-in. The Studio is on the same site, so its requests carry the
// editor's website session.
//
// Editors and administrators only, checked here on every request with the website's sign-in, as
// for the picker's list (../route.ts), whose list from Zeffy this shares: one request to Zeffy a
// minute at most, for both. The site's Zeffy API key stays on the server: the answer holds each
// ticket sale's id, title, public link, dates and description, nothing more, and never Zeffy's own
// error messages. It only reads: nothing here writes to Zeffy or to Sanity.
//
// GET /api/zeffy/campaigns/import answers 200 with a TicketSalesImportList, or { problem } with
// 401 sign-in, 403 not-editor, or 503 not-connected, unreachable or busy (with Retry-After). See
// lib/zeffy/ticket-sale-link.ts.

export async function GET(): Promise<Response> {
  // Answer each request as it comes, never from the build: who is asking decides the answer.
  await connection();
  // Without Supabase nobody can sign in, so nobody can be an editor.
  if (!readSupabaseConfig()) return problem(401, "sign-in");
  const user = await getCurrentUser();
  if (!user) return problem(401, "sign-in");
  if (!(await seesTicketSales(user.id))) return problem(403, "not-editor");

  const result = await ticketSales.list();
  switch (result.status) {
    case "not-connected":
    case "unreachable":
      return problem(503, result.status);
    case "busy":
      return problem(503, "busy", result.retryAfterSeconds);
  }

  const answer: TicketSalesImportList = {
    sales: result.sales.map(({ id, title, url, dates, description }) => ({
      id,
      title,
      url,
      dates,
      description,
    })),
  };
  return Response.json(answer, { headers: HEADERS });
}

const HEADERS = {
  // For one editor, at one moment: no browser or CDN keeps it.
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex",
};

function problem(status: number, kind: TicketSalesProblem, retryAfterSeconds?: number): Response {
  const answer: TicketSalesError =
    retryAfterSeconds === undefined ? { problem: kind } : { problem: kind, retryAfterSeconds };
  return Response.json(answer, {
    status,
    headers:
      retryAfterSeconds === undefined
        ? HEADERS
        : { ...HEADERS, "Retry-After": String(retryAfterSeconds) },
  });
}
