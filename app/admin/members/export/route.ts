import { connection, type NextRequest } from "next/server";
import { listMembers, seesMemberList } from "@/lib/admin/members";
import {
  MEMBERS_PATH,
  filterMembers,
  memberFiltersQuery,
  membersCsv,
  membersCsvName,
  readMemberFilters,
  withStatus,
  type MemberRow,
} from "@/lib/admin/members-state";
import { getCurrentUser } from "@/lib/auth/user";
import { SIGN_IN_PATH } from "@/lib/site/navigation";

// The members screen's CSV export (backlog A-1): /admin/members/export, with the list's search and
// filters in the address, downloads the members the list shows. Administrators and membership
// managers only, checked here as on the page; the profiles are read as the staff member, so row
// level security applies too. Nothing is cached: each request checks the session and the role.

const NO_STORE = { "Cache-Control": "private, no-store" };

function refusal(status: number, message: string): Response {
  return new Response(`${message}\n`, {
    status,
    headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function GET(request: NextRequest) {
  await connection();
  const params = request.nextUrl.searchParams;
  const filters = readMemberFilters({
    q: params.get("q") ?? undefined,
    status: params.get("status") ?? undefined,
    level: params.get("level") ?? undefined,
  });

  const user = await getCurrentUser();
  if (!user) {
    // Back to the list after signing in, not straight into a download.
    const next = `${MEMBERS_PATH}${memberFiltersQuery(filters)}`;
    return new Response(null, {
      status: 307,
      headers: { ...NO_STORE, Location: `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}` },
    });
  }

  let members: MemberRow[];
  try {
    if (!(await seesMemberList(user.id))) {
      return refusal(
        403,
        "Only administrators and membership managers can export the member list.",
      );
    }
    members = await listMembers();
  } catch (cause) {
    console.error("Exporting the member list failed:", cause);
    return refusal(503, "The member list can't be exported right now. Please try again later.");
  }

  const now = new Date();
  const listed = filterMembers(withStatus(members, now), filters);
  // Who downloaded member data, and how much: by profile id, never by address.
  console.info(`Member list exported by profile ${user.id}: ${listed.length} members`);
  return new Response(membersCsv(listed), {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${membersCsvName(now)}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
