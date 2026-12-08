import type { ReactNode } from "react";

/**
 * A page's placeholder while its main part loads: the fallback of the `<Suspense>` around it. While
 * it's on the page, the footer is hidden and out of the page's flow (app/globals.css), so the
 * content moves nothing on screen when it takes the placeholder's place (backlog Q-2,
 * docs/performance.md).
 */
export function PageLoading({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <p data-page-loading="" className="mx-auto w-full max-w-site px-gutter py-10">
      {children}
    </p>
  );
}
