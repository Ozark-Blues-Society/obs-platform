import type { Metadata } from "next";
import { NOT_FOUND_TITLE, NotFoundContent } from "@/components/layout/not-found-content";

export const metadata: Metadata = { title: NOT_FOUND_TITLE };

// The 404 page for a page, post, event or listing that doesn't exist (backlog P-7): what a
// notFound() in a route of this group shows, inside this group's layout (app/not-found.tsx shows
// the same for addresses no route answers).
export default function NotFound() {
  return <NotFoundContent />;
}
