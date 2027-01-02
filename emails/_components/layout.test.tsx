// @vitest-environment node
// The header every email shares (layout.tsx): the Society's logo, loaded from the site, and its name
// in text. Also the logo file the emails load, and the copy of the header in Supabase Auth's emails.
import { readdirSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { render } from "react-email";
import { describe, expect, it } from "vitest";
import { colors } from "../_lib/theme";
import { EMAIL_LOGO, EMAIL_LOGO_HEIGHT, EmailLayout } from "./layout";

const SITE = "https://blues.example.org";
const WIDTH = 98;

const email = (
  <EmailLayout title="A title" preview="A preview" siteUrl={SITE} reason="A reason.">
    <p>The email&apos;s own content</p>
  </EmailLayout>
);
const html = await render(email);

/** Each <img> tag's attributes. */
const images = (markup: string) =>
  [...markup.matchAll(/<img\b([^>]*)>/g)].map(([, attributes]) =>
    Object.fromEntries(
      [...attributes!.matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]),
    ),
  );

describe("the emails' header", () => {
  it("shows the Society's logo from the site, with its name as alt text, 80px high", () => {
    expect(images(html)).toEqual([
      expect.objectContaining({
        src: `${SITE}${EMAIL_LOGO.path}`,
        alt: "Ozark Blues Society of Northwest Arkansas",
        width: String(WIDTH),
        height: String(EMAIL_LOGO_HEIGHT),
      }),
    ]);
    // The logo keeps its proportions, to within half a pixel.
    expect(
      Math.abs((EMAIL_LOGO_HEIGHT * EMAIL_LOGO.width) / EMAIL_LOGO.height - WIDTH),
    ).toBeLessThan(0.5);
  });

  it("links the logo to the site's home page", () => {
    expect(html).toMatch(/<a href="https:\/\/blues\.example\.org\/"[^>]*><img /);
  });

  it("names the Society in text beside the logo, for email apps that hold back images", () => {
    // Screen readers already have the name from the alt text, so they skip this copy.
    expect(html).toMatch(/<td aria-hidden="true"[^>]*>Ozark Blues Society<\/td>/);
    // The approved concept's placeholder tagline isn't the Society's.
    expect(html).not.toMatch(/keeping the blues alive/i);
  });

  it("is left out of the plain-text version", async () => {
    const text = await render(email, { plainText: true });
    expect(text.trim()).toMatch(/^The email's own content\n/);
  });
});

/** The chunks of a PNG file, by type. A type that comes more than once (IDAT) is joined up. */
function pngChunks(file: Buffer): Map<string, Buffer> {
  expect(file.subarray(0, 8).toString("hex"), "a PNG file").toBe("89504e470d0a1a0a");
  const chunks = new Map<string, Buffer>();
  for (let offset = 8; offset < file.length;) {
    const length = file.readUInt32BE(offset);
    const type = file.toString("latin1", offset + 4, offset + 8);
    const data = file.subarray(offset + 8, offset + 8 + length);
    chunks.set(type, Buffer.concat([chunks.get(type) ?? Buffer.alloc(0), data]));
    offset += 12 + length;
  }
  return chunks;
}

describe("the logo file (public/email/obs-logo.png)", () => {
  const chunks = pngChunks(
    readFileSync(new URL(`../../public${EMAIL_LOGO.path}`, import.meta.url)),
  );
  const header = chunks.get("IHDR")!;

  it("is the size that EMAIL_LOGO says", () => {
    expect([header.readUInt32BE(0), header.readUInt32BE(4)]).toEqual([
      EMAIL_LOGO.width,
      EMAIL_LOGO.height,
    ]);
  });

  it("has the header's blue behind the logo, with nothing transparent", () => {
    const [bitDepth, colorType] = [header[8], header[9]];
    // Palette (3) or RGB (2), 8 bits: no alpha channel, and no transparency chunk either.
    expect([bitDepth, [2, 3].includes(colorType!)]).toEqual([8, true]);
    expect(chunks.has("tRNS")).toBe(false);
    // The top-left pixel. The first byte of the first row is its filter; whichever filter it is,
    // the next bytes are the first pixel's own values (a palette index, or red, green and blue).
    const rows = inflateSync(chunks.get("IDAT")!);
    const pixel =
      colorType === 3
        ? chunks.get("PLTE")!.subarray(rows[1]! * 3, rows[1]! * 3 + 3)
        : rows.subarray(1, 4);
    expect(`#${pixel.toString("hex")}`).toBe(colors.primaryDark);
  });
});

describe("Supabase Auth's emails (supabase/templates)", () => {
  const folder = new URL("../../supabase/templates/", import.meta.url);
  const templates = readdirSync(folder).filter((file) => file.endsWith(".html"));

  it("finds the templates", () => {
    expect(templates).toEqual(
      expect.arrayContaining(["email-change.html", "email-changed.html", "magic-link.html"]),
    );
  });

  it.each(templates)("%s has the same header", (file) => {
    const template = readFileSync(new URL(file, folder), "utf8");
    expect(images(template)).toEqual([
      expect.objectContaining({
        src: `{{ .SiteURL }}${EMAIL_LOGO.path}`,
        alt: EMAIL_LOGO.alt,
        width: String(WIDTH),
        height: String(EMAIL_LOGO_HEIGHT),
      }),
    ]);
    expect(template).toMatch(/<a href="\{\{ \.SiteURL \}\}\/"[^>]*>\s*<img\b/);
    expect(template).toContain(`background-color: ${colors.primaryDark};`);
    expect(template).toMatch(/<td\s+aria-hidden="true"[^>]*>\s*Ozark Blues Society\s*<\/td>/);
  });

  it.each(templates)("%s uses only the emails' colors", (file) => {
    const template = readFileSync(new URL(file, folder), "utf8");
    const palette = new Set<string>(Object.values(colors));
    const used = template.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    expect(used.length).toBeGreaterThan(5);
    expect(used.filter((color) => !palette.has(color.toLowerCase()))).toEqual([]);
  });
});
