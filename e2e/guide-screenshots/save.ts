import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "@playwright/test";

type Sharp = (input: Buffer) => {
  png(options: Record<string, unknown>): { toFile(file: string): Promise<unknown> };
};

/** sharp, the image library Next.js installs for its image optimization, if it's there. */
function findSharp(root: string): Sharp | undefined {
  try {
    const next = createRequire(path.join(root, "package.json")).resolve("next");
    return createRequire(next)("sharp") as Sharp;
  } catch {
    return undefined;
  }
}

/**
 * Saves a screenshot as docs/volunteer-guide/images/<name>.png. With sharp there, as a 256-colour
 * PNG, which looks the same for these screens at about a third of the size.
 */
export async function savePng(png: Buffer, name: string) {
  const root = path.resolve(test.info().project.testDir, "../..");
  const file = path.join(root, "docs/volunteer-guide/images", `${name}.png`);
  const sharp = findSharp(root);
  if (sharp) {
    await sharp(png)
      .png({ palette: true, quality: 90, effort: 10, compressionLevel: 9 })
      .toFile(file);
  } else {
    await writeFile(file, png);
  }
}
