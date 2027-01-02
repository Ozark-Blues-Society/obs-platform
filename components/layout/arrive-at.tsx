"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Takes a visitor who came by a link to a section, such as /join#sponsor, to it again once the part
 * of the page this sits in has streamed in. The browser goes there as soon as the page shows, and
 * the parts that come later push the section down, often off the screen. Photos above it do the
 * same, since they have no height until they load. So this goes there again whenever the section's
 * part of the page changes height, until the visitor scrolls.
 */
export function ArriveAt({ id }: { id: string }) {
  // Once a visit. Next.js keeps a page people leave, and runs its effects again when they're back.
  // This ID is new when they come by a link, and the same when they press Back or Forward. Those
  // are the browser's to handle: it usually returns to the place they left.
  const { bfcacheId: visit } = useRouter();
  const arrived = useRef<string>(null);
  useEffect(() => {
    if (arrived.current === visit || window.location.hash !== `#${id}`) return;
    const section = document.getElementById(id);
    if (!section?.parentElement) return;
    let place = 0;
    const goThere = () => {
      section.scrollIntoView();
      place = window.scrollY;
    };
    goThere();
    // Runs once at the start, and then before the browser shows that part at a new height.
    const height = new ResizeObserver(() => {
      arrived.current = visit;
      // The page is somewhere else once the visitor scrolls, or the browser does: to the place they
      // left, or to keep the section where it was as the page grows (Safari only from version 27).
      if (Math.abs(window.scrollY - place) <= 1) goThere();
    });
    // Not the whole page: opening the menu on a phone or tablet makes that taller too, and going to
    // the section would push the menu off the screen.
    height.observe(section.parentElement);
    return () => height.disconnect();
  }, [id, visit]);
  return null;
}
