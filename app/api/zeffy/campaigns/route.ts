import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/user";
import { readSupabaseConfig } from "@/lib/supabase/config";
import {
  TICKET_SALES_PAGE_SIZE,
  type TicketSalesError,
  type TicketSalesPage,
  type TicketSalesProblem,
} from "@/lib/zeffy/ticket-sale-link";
import { seesTicketSales, ticketSales } from "@/lib/zeffy/ticket-sales";

// The Society's ticket sales on Zeffy, a page at a time, for the event's Zeffy ticket sale field in
// the Content Studio (backlog Z-1, sanity/components/zeffy-campaign-input.tsx). The Studio is on
// the same site, so its requests carry the editor's website session.
//
// Editors and administrators only, checked here on every request, with the website's sign-in (the
// Studio's own Sanity sign-in is Sanity's business). The site's Zeffy API key stays on the server:
// the answer holds each ticket sale's id, title, public link and dates, nothing more, and never
// Zeffy's own error messages.
//
// GET /api/zeffy/campaigns?page=2 answers 200 with a TicketSalesPage, or { problem } with 401
// sign-in, 403 not-editor, 400 bad-request, or 503 not-connected, unreachable or busy (with
// Retry-After). See lib/zeffy/ticket-sale-link.ts.

/** A page number as the picker sends it: 1 to 9999. */
const PAGE = /^[1-9]\d{0,3}$/;

export async function GET(request: Request): Promise<Response> {
  // Answer each request as it comes, never from the build: who is asking decides the answer.
  await connection();
  // Without Supabase nobody can sign in, so nobody can be an editor.
  if (!readSupabaseConfig()) return problem(401, "sign-in");
  const user = await getCurrentUser();
  if (!user) return problem(401, "sign-in");
  if (!(await seesTicketSales(user.id))) return problem(403, "not-editor");

  const pageParam = new URL(request.url).searchParams.get("page") ?? "1";
  if (!PAGE.test(pageParam)) return problem(400, "bad-request");

  const result = await ticketSales.list();
  switch (result.status) {
    case "not-connected":
    case "unreachable":
      return problem(503, result.status);
    case "busy":
      return problem(503, "busy", result.retryAfterSeconds);
  }

  const total = result.sales.length;
  const pageCount = Math.max(1, Math.ceil(total / TICKET_SALES_PAGE_SIZE));
  const page = Math.min(Number(pageParam), pageCount);
  const start = (page - 1) * TICKET_SALES_PAGE_SIZE;
  const answer: TicketSalesPage = {
    // The picker shows no description: the import's route (./import/route.ts) sends those.
    sales: result.sales
      .slice(start, start + TICKET_SALES_PAGE_SIZE)
      .map(({ id, title, url, dates }) => ({ id, title, url, dates })),
    page,
    pageCount,
    total,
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
