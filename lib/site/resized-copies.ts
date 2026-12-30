import { NextResponse, type NextRequest } from "next/server";

/**
 * Where an image service makes a copy of a picture at another size: Next.js's address, the one of
 * Netlify's service, which does the work for it there, and one that Netlify's older adapter used and
 * that its present one still answers.
 */
const RESIZERS = ["/_next/image", "/.netlify/images", "/_ipx"];

/** The pictures built into the site, such as the header's logo. */
const BUILT_IN = /^\/_next\/static\/media\/[\w.~-]+$/;

/**
 * The answer to a request for such a copy, or null when it's for something else. Only the pictures
 * built into the site may be copied: an image service keeps its copies, so one of an artist's photo
 * would go on showing after the listing is hidden (decision 0041).
 *
 * Netlify's takes any picture on the site and has no setting to say which, so it's said here. The
 * proxy runs for the copies it has already made too. Photos from the Studio don't come this way:
 * Sanity's own service resizes those.
 */
export function resizedCopy(request: NextRequest): NextResponse | null {
  const { pathname, searchParams } = request.nextUrl;
  // Netlify reads "/%5Fnext//image" as "/_next/image".
  const address = pathname.replace(/%[0-7][\da-f]/gi, decodeURIComponent).replace(/\/+/g, "/");
  if (!RESIZERS.some((resizer) => address.startsWith(resizer))) return null;

  // Asked for two pictures at once, one address copies the first and another the last.
  const pictures = searchParams.getAll("url");
  return pictures.length === 1 && BUILT_IN.test(pictures[0])
    ? NextResponse.next()
    : new NextResponse(null, { status: 404 });
}
