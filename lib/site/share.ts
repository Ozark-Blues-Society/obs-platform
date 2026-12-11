import type { Metadata } from "next";
import { blockPhoto } from "@/lib/pages/blocks";
import { dataset, projectId } from "@/sanity/env";

export const SITE_NAME = "Ozark Blues Society";

/**
 * What every page's share preview says about the site (app/layout.tsx). A page that sets its own
 * `openGraph` replaces the whole of it, so it starts from these.
 */
export const SHARE_DEFAULTS = { siteName: SITE_NAME, type: "website", locale: "en_US" } as const;

/** The share image's size: what Facebook, LinkedIn and messaging apps ask for. */
export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;

type Crop = { top: number; bottom: number; left: number; right: number };
type Hotspot = { x: number; y: number };

const ASSET = /^image-([A-Za-z0-9]+)-(\d+)x(\d+)-([a-z0-9]+)$/;
const NO_CROP: Crop = { top: 0, bottom: 0, left: 0, right: 0 };
const CENTRE: Hotspot = { x: 0.5, y: 0.5 };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * The part of a `width` x `height` photo a share image shows: the largest piece of the share
 * image's shape inside the editor's crop, centred on their focal point as far as the crop allows,
 * as Sanity's own image builder fits a photo (so the site's photos and their previews agree).
 * Returns left, top, width and height in pixels.
 */
export function shareRect(
  width: number,
  height: number,
  crop: Crop = NO_CROP,
  hotspot: Hotspot = CENTRE,
): [number, number, number, number] {
  const left = Math.round(crop.left * width);
  const top = Math.round(crop.top * height);
  const cropWidth = Math.round(width - crop.right * width) - left;
  const cropHeight = Math.round(height - crop.bottom * height) - top;
  const ratio = SHARE_WIDTH / SHARE_HEIGHT;
  if (cropWidth / cropHeight > ratio) {
    // Wider than a share image: trim the sides.
    const part = Math.round(cropHeight * ratio);
    const x = clamp(Math.round(hotspot.x * width - part / 2), left, left + cropWidth - part);
    return [x, top, part, cropHeight];
  }
  // Taller: trim the top and bottom.
  const part = Math.round(cropWidth / ratio);
  const y = clamp(Math.round(hotspot.y * height - part / 2), top, top + cropHeight - part);
  return [left, y, cropWidth, part];
}

/**
 * A Studio photo as a page's share image, from Sanity's image CDN at 1200 x 630, or undefined
 * when there's no photo. Only for photos everyone may see: an event's photo and a post's cover are
 * public even on a members-only one (sanity/content's PUBLIC_FIELDS).
 */
export function shareImage(value: unknown) {
  const photo = blockPhoto(value);
  if (!photo) return undefined;
  const { asset, crop, hotspot } = photo.image as {
    asset: { _ref: string };
    crop?: Crop;
    hotspot?: Hotspot;
  };
  const [, id, w, h, format] = ASSET.exec(asset._ref) ?? [];
  if (!id) return undefined;
  const [width, height] = [Number(w), Number(h)];
  // Written out, as Sanity's own builder writes it: a URLSearchParams would encode the commas.
  const rect = shareRect(width, height, crop, hotspot).join(",");
  const query = `rect=${rect}&w=${SHARE_WIDTH}&h=${SHARE_HEIGHT}&fit=crop`;
  return {
    url: `https://cdn.sanity.io/images/${projectId}/${dataset}/${id}-${width}x${height}.${format}?${query}`,
    width: SHARE_WIDTH,
    height: SHARE_HEIGHT,
    alt: photo.alt,
  };
}

/**
 * The share preview for a page with a photo of its own: the site's defaults with that photo instead
 * of the logo. Nothing without a photo, so the page keeps the logo (app/opengraph-image.jpg).
 */
export function sharePhoto(value: unknown): Pick<Metadata, "openGraph"> {
  const image = shareImage(value);
  return image ? { openGraph: { ...SHARE_DEFAULTS, images: [image] } } : {};
}
