import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Tabs to `stop` and expects a visible outline around the whole of `box`: the stop itself, or the
 * card its link covers. The outline may run just outside the box or just inside it. It compares
 * photos of the box with the focus and without, so it sees what a person would. An outline that a
 * box around it cuts off (`overflow-hidden`), or that runs off the page, isn't there, though the
 * browser's computed styles and axe say nothing of it.
 */
export async function expectFocusOutline(page: Page, stop: Locator, box: Locator = stop) {
  // Come to it with the Tab key: that's when browsers show where the focus is.
  await stop.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(stop).toBeFocused();

  await box.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const { x, y, width, height } = (await box.boundingBox())!;
  // px outside the box: more than the outline takes, and short of the next card. A box at the
  // window's edge has none there: Playwright cuts the photo off at the window.
  const around = 6;
  const clip = {
    x: Math.floor(x) - around,
    y: Math.floor(y) - around,
    width: Math.ceil(width) + 2 * around,
    height: Math.ceil(height) + 2 * around,
  };
  const focused = await page.screenshot({ clip });
  await stop.blur();
  const plain = await page.screenshot({ clip });
  const photos = [focused, plain].map((photo) => photo.toString("base64"));
  expect(
    await page.evaluate(changedAlongSides, { photos, around, corner: 20 }),
    "how much of each side has an outline along it while the focus is there",
  ).toEqual({ top: 1, right: 1, bottom: 1, left: 1 });
}

/**
 * For each side of two photos of the same place, how much of it (0 to 1) has a pixel whose color
 * clearly differs from one photo to the other: by a contrast of 2.5:1. It looks twice `around` px
 * into the photo, so on both sides of the box's edge.
 * (The outline's white ring has 13:1 or more against the page, its bands and its cards:
 * docs/design/tokens.md.)
 * It skips `corner` px at each end, for round corners. Runs in the page, which decodes the photos
 * (PNGs).
 */
async function changedAlongSides({
  photos,
  around,
  corner,
}: {
  photos: string[];
  around: number;
  corner: number;
}) {
  const [one, other] = await Promise.all(
    photos.map(async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.width, image.height];
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    }),
  );
  const { width, height } = one;
  const luminance = ({ data }: ImageData, x: number, y: number) => {
    const [r, g, b] = [0, 1, 2].map((channel) => {
      const c = data[(y * width + x) * 4 + channel] / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const differs = (x: number, y: number) => {
    const [a, b] = [luminance(one, x, y), luminance(other, x, y)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 2.5;
  };
  // A phone's photos have more than one pixel per CSS px.
  const [deep, skip] = [2 * around, corner].map((px) => Math.round(px * devicePixelRatio));
  const share = (length: number, pixel: (along: number, inward: number) => [number, number]) => {
    let changed = 0;
    for (let along = skip; along < length - skip; along++) {
      for (let inward = 0; inward < deep; inward++) {
        if (differs(...pixel(along, inward))) {
          changed++;
          break;
        }
      }
    }
    return changed / (length - 2 * skip);
  };
  return {
    top: share(width, (along, inward) => [along, inward]),
    right: share(height, (along, inward) => [width - 1 - inward, along]),
    bottom: share(width, (along, inward) => [along, height - 1 - inward]),
    left: share(height, (along, inward) => [inward, along]),
  };
}
