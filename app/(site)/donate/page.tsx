import type { Metadata } from "next";
import { Suspense } from "react";
import { DonatePage } from "@/components/donate/donate-page";
import { PageLoading } from "@/components/layout/page-loading";

export const metadata: Metadata = {
  title: "Donate · Ozark Blues Society",
  description:
    "Give to the Ozark Blues Society: your gift helps keep the blues alive in the Ozarks.",
};

// Donate (backlog P-6, decision 0007): what gifts pay for, and the Society's donation form on Zeffy,
// embedded in the page. Zeffy takes the gift and keeps its records; the site stores nothing about
// donations. The words and the form's address are in Site settings, so the page reads them at
// request time.
export default function Donate() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DonatePage />
    </Suspense>
  );
}
