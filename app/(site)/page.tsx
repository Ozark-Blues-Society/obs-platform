import { Suspense } from "react";
import { HomePage } from "@/components/home/home-page";

// The home page (backlog P-1): the approved design (D-4) filled from the Studio. It reads the
// session and the content, so everything below the layout renders at request time.
export default function Home() {
  return (
    <Suspense fallback={<p className="mx-auto w-full max-w-site px-gutter py-10">Loading…</p>}>
      <HomePage />
    </Suspense>
  );
}
