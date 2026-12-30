import type { Page } from "@playwright/test";

// Photos for the tests of the forms that make a photo smaller before it's sent
// (lib/photos/shrink-photo.ts): one as a phone saves it, and what became of it.

/** Text a camera or phone writes in a photo, which must not reach the public. */
export const TAKEN_AT = "Taken at 12 Hidden Hollow Road";

/**
 * `jpeg` as a phone would save it: with a note of where it was taken, and "turn it a quarter turn
 * clockwise to show it" (orientation 6), which is how phones save a photo taken upright.
 */
function asAPhoneSaves(jpeg: Buffer): Buffer {
  const note = Buffer.from(`${TAKEN_AT}\0`, "latin1");
  const tiff = Buffer.alloc(38 + note.length);
  tiff.write("II*\0", 0, "latin1"); // little-endian TIFF
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8); // two entries, in tag order
  tiff.writeUInt16LE(0x010e, 10); // ImageDescription, text at byte 38
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(note.length, 14);
  tiff.writeUInt32LE(38, 18);
  tiff.writeUInt16LE(0x0112, 22); // Orientation, 6
  tiff.writeUInt16LE(3, 24);
  tiff.writeUInt32LE(1, 26);
  tiff.writeUInt16LE(6, 30);
  tiff.writeUInt32LE(0, 34); // no more
  note.copy(tiff, 38);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, jpeg.subarray(2)]);
}

/**
 * A photo `width` pixels wide and half as high, red on its left half and blue on its right, as a
 * phone saves it: shown upright, it's half as wide as it's high, with the red at the top.
 */
export async function phonePhoto(page: Page, width = 1600): Promise<Buffer> {
  const base64 = await page.evaluate(async (width) => {
    const half = width / 2;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = half;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "rgb(200, 0, 0)";
    context.fillRect(0, 0, half, half);
    context.fillStyle = "rgb(0, 0, 200)";
    context.fillRect(half, 0, half, half);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg"));
    const bytes = new Uint8Array(await blob!.arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  }, width);
  return asAPhoneSaves(Buffer.from(base64, "base64"));
}

/** The size of a picture, and its color near the top and near the bottom, as the browser shows it. */
export async function look(page: Page, jpeg: Buffer) {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const color = (y: number) => {
      const [red, green, blue] = context.getImageData(Math.floor(canvas.width / 2), y, 1, 1).data;
      return red > 150 && blue < 60
        ? "red"
        : blue > 150 && red < 60
          ? "blue"
          : `${red},${green},${blue}`;
    };
    return {
      size: [canvas.width, canvas.height],
      top: color(20),
      bottom: color(canvas.height - 20),
    };
  }, jpeg.toString("base64"));
}
