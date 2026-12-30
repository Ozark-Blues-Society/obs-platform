"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SIGN_IN_PATH } from "@/lib/site/navigation";

/**
 * Sign in, and come back to this page. A not-found page isn't told its address, so the link reads it
 * in the browser's router. Put it inside a `<Suspense>` boundary: the address isn't known while the
 * page's static part is made.
 */
export function SignInHereLink() {
  const path = usePathname();
  return <Link href={`${SIGN_IN_PATH}?next=${encodeURIComponent(path)}`}>Sign in</Link>;
}
