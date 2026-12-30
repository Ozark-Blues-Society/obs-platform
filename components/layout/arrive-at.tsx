"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Takes a visitor who came by a link to a section, such as /join#sponsor, to it again once the part
 * of the page this sits in has streamed in. The browser goes there as soon as the page shows, and
 * the parts that come later push the section down, often off the screen.
 */
export function ArriveAt({ id }: { id: string }) {
  // Once a visit. Next.js keeps a page people leave, and runs its effects again when they're back.
  // This ID is new when they come by a link, and the same when they press Back or Forward. Then the
  // browser decides: Firefox returns to the place they left, Chrome goes to the section.
  const { bfcacheId: visit } = useRouter();
  const arrived = useRef<string>(null);
  useEffect(() => {
    if (arrived.current === visit) return;
    arrived.current = visit;
    if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id, visit]);
  return null;
}
