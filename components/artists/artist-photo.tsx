"use client";

import { useState } from "react";
import { PlaceholderPhoto } from "@/components/ui/placeholder-photo";

/**
 * An artist's photo, filling its container and cropped to fit, or the drawn stage scene when the
 * photo doesn't load: nothing makes sure that a listing's photo is still in Storage.
 */
export function ArtistPhoto({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <PlaceholderPhoto />;
  return (
    // Not next/image: its optimizer would keep a copy at an address that goes on working after the
    // listing is hidden.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // It can fail before the page's scripts run, when nothing listens for it yet.
      ref={(image) => {
        if (image?.complete && image.naturalWidth === 0) setFailed(true);
      }}
      onError={() => setFailed(true)}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      // The upper part of a tall photo is where the faces are.
      className="block size-full object-cover object-[50%_25%]"
    />
  );
}
