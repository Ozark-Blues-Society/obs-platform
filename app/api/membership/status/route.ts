import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import type { MembershipStatus } from "@/lib/join/thanks";
import { getViewer } from "@/lib/members/viewer";

// The signed-in member's own membership, for the thank-you page after paying (backlog M-4,
// /join/thanks), which asks every few seconds until the payment webhook (M-5) records the payment.
// The session decides whose: the route takes no parameters, reads the profile as the member, and
// row level security lets them read only their own. A visitor gets a 401. Never stored by a cache.

const PRIVATE = { "cache-control": "private, no-store" };

export async function GET(): Promise<Response> {
  // Answer every request fresh: Cache Components would otherwise try to prerender this route.
  await connection();
  let viewer;
  try {
    viewer = await getViewer();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Reading the member's membership status failed:", error);
    return Response.json(
      { error: "Your membership can't be checked right now." },
      { status: 503, headers: PRIVATE },
    );
  }
  if (viewer.kind !== "member") {
    return Response.json(
      { error: "Sign in to check your membership." },
      { status: 401, headers: PRIVATE },
    );
  }
  const status: MembershipStatus = { level: viewer.level, expiresAt: viewer.expiresAt };
  return Response.json(status, { headers: PRIVATE });
}
