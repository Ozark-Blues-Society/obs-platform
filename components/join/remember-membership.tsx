"use client";

import { useEffect } from "react";
import { saveBaseline, tabStorage, type MembershipStatus } from "@/lib/join/thanks";

/**
 * Keeps the signed-in member's membership, as the Join page found it, in the tab for the thank-you
 * page (see saveBaseline in lib/join/thanks.ts). It shows nothing.
 */
export function RememberMembership({
  memberId,
  status,
}: {
  memberId: string;
  status: MembershipStatus;
}) {
  useEffect(() => {
    saveBaseline(tabStorage(), memberId, status, new Date());
  }, [memberId, status]);
  return null;
}
