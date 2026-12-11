import { describe, expect, it } from "vitest";
import { dataset, projectId } from "@/sanity/env";
import { SHARE_DEFAULTS, shareImage, sharePhoto, shareRect } from "./share";

const photo = (ref: string, more: Record<string, unknown> = {}) => ({
  _type: "image",
  asset: { _type: "reference", _ref: ref },
  alt: "A band on stage",
  ...more,
});

describe("shareRect", () => {
  it("trims a wide photo's sides and a tall one's top and bottom, around the middle", () => {
    expect(shareRect(2000, 600)).toEqual([429, 0, 1143, 600]);
    expect(shareRect(1600, 900)).toEqual([0, 30, 1600, 840]);
  });

  it("centres on the focal point, as far as the photo allows", () => {
    expect(shareRect(2000, 600, undefined, { x: 0.3, y: 0.5 })).toEqual([29, 0, 1143, 600]);
    expect(shareRect(2000, 600, undefined, { x: 0.05, y: 0.5 })).toEqual([0, 0, 1143, 600]);
    expect(shareRect(1600, 900, undefined, { x: 0.5, y: 0.95 })).toEqual([0, 60, 1600, 840]);
  });

  it("stays inside the editor's crop", () => {
    const crop = { top: 0.1, bottom: 0, left: 0.25, right: 0.25 };
    expect(shareRect(1600, 900, crop)).toEqual([400, 240, 800, 420]);
    expect(shareRect(1600, 900, crop, { x: 0.5, y: 0.05 })).toEqual([400, 90, 800, 420]);
  });
});

describe("shareImage", () => {
  it("asks Sanity's image CDN for the photo at 1200 x 630, cropped as the site crops it", () => {
    expect(shareImage(photo("image-abc123-1600x900-jpg"))).toEqual({
      url: `https://cdn.sanity.io/images/${projectId}/${dataset}/abc123-1600x900.jpg?rect=0,30,1600,840&w=1200&h=630&fit=crop`,
      width: 1200,
      height: 630,
      alt: "A band on stage",
    });
    const cropped = shareImage(
      photo("image-abc123-1600x900-png", {
        crop: { top: 0.1, bottom: 0, left: 0.25, right: 0.25 },
        hotspot: { x: 0.5, y: 0.05, width: 0.2, height: 0.2 },
      }),
    );
    expect(cropped?.url).toMatch(
      /\/abc123-1600x900\.png\?rect=400,90,800,420&w=1200&h=630&fit=crop$/,
    );
  });

  it("is undefined without a photo", () => {
    expect(shareImage(undefined)).toBeUndefined();
    expect(shareImage({ _type: "image" })).toBeUndefined();
    expect(shareImage(photo("file-abc123-pdf"))).toBeUndefined();
  });
});

describe("sharePhoto", () => {
  it("gives the share preview the photo, keeping the site's other defaults", () => {
    expect(sharePhoto(photo("image-abc123-1600x900-jpg"))).toEqual({
      openGraph: { ...SHARE_DEFAULTS, images: [shareImage(photo("image-abc123-1600x900-jpg"))] },
    });
  });

  it("leaves the preview alone without a photo, so the page keeps the logo", () => {
    expect(sharePhoto(undefined)).toEqual({});
    expect(sharePhoto(null)).toEqual({});
  });
});
