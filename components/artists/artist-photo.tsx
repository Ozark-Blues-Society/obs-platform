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
    // Not next/image: the copy its image service keeps would go on showing after the listing is
    // hidden, so the site doesn't let one be made (lib/site/resized-copies.ts).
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
