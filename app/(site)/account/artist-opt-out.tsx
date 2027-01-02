"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-fields";
import { ARTIST_LISTING_MESSAGES, type OptOutResult } from "@/lib/artists/artist-listing-state";

/**
 * Takes the member's artist listing out of the Artist Directory, or puts it back (decision 0041).
 * My Account shows the listing afresh once it's done, so the button then offers the other one.
 */
export function ArtistOptOut({
  optedOut,
  offered,
  headingId,
  setOptOut,
}: {
  optedOut: boolean;
  /** False with nothing filled in: an empty listing isn't shown, so there's nothing to opt out of. */
  offered: boolean;
  /** The card's heading, which takes the focus when a press takes the button away. */
  headingId: string;
  // The Server Function arrives as a prop, so the button can be tested on its own.
  setOptOut: (input: { optedOut: boolean }) => Promise<OptOutResult>;
}) {
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pressed = useRef(false);

  // Opting back in with nothing filled in takes the button away, and the focus with it. Whoever
  // pressed it goes on from the card's heading: the link to fill the listing in comes next.
  useEffect(() => {
    if (offered || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) document.getElementById(headingId)?.focus();
  }, [offered, headingId]);

  function onClick() {
    pressed.current = true;
    // The last press's message goes first, so the next one is a new element, which screen readers
    // read out even when it says the same.
    setDone(null);
    setError(null);
    const next = !optedOut;
    startTransition(async () => {
      let result: OptOutResult;
      try {
        result = await setOptOut({ optedOut: next });
      } catch {
        // The request didn't get through, or the server couldn't answer it.
        result = { status: "error", message: ARTIST_LISTING_MESSAGES.unavailable };
      }
      if (result.status === "error") {
        setError(result.message);
      } else {
        setDone(next ? "You've opted out of the Artist Directory." : "You've opted back in.");
      }
    });
  }

  return (
    <div>
      {offered && (
        <Button variant="ghost" size="sm" pending={pending} onClick={onClick}>
          {optedOut ? "Opt back in" : "Opt out of the directory"}
        </Button>
      )}
      {/* Always in the page, so screen readers announce it when it appears, and it stays when the
          button goes. */}
      <div role="status">{done && <p className="mt-2 text-sm text-muted">{done}</p>}</div>
      {error && <FormError className="mt-2">{error}</FormError>}
    </div>
  );
}
