/**
 * Makes a photo smaller in the browser before it's sent: the right way up, at most `longestSide`
 * pixels on its longest side, as a JPEG. The picture is drawn afresh, so what the camera wrote in
 * the file (where and when it was taken, and with which phone) stays behind. Null when the browser
 * can't read the file as a picture.
 */
export async function shrinkPhoto(photo: Blob, longestSide: number): Promise<Blob | null> {
  const url = URL.createObjectURL(photo);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth, naturalHeight } = image;
    // Some browsers give a drawing (SVG) without a set size a width of 0.
    if (!naturalWidth || !naturalHeight) return null;
    const scale = Math.min(1, longestSide / Math.max(naturalWidth, naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    // A JPEG has no see-through parts: a logo's background comes out white instead of black.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
