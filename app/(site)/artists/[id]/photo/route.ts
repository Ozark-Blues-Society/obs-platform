import { connection } from "next/server";
import { photoVersion } from "@/lib/artists/directory-state";
import { ARTIST_PHOTO_BUCKET } from "@/lib/artists/my-artist-listing";
import { isListingId } from "@/lib/listings/public-state";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// The photo of an artist's listing (decision 0041), at an address made from the listing's id
// (artistPhotoPath). It's there for whoever can read the listing: anyone while it's in the Artist
// Directory, and otherwise only its artist and the administrators.
//
// The listing is read as the person asking, on every request, so a listing that's hidden, opted out
// or past its membership takes its photo with it. Nobody but the artist sees the photo in Storage
// (supabase/migrations/20261230060000_artist_photos_by_link_only.sql), so the service role fetches
// it, and only the one the listing names. It's sent from here and not through a signed link: a link
// names the member's account, and goes on working after the listing is hidden.
export async function GET(request: Request, { params }: RouteContext<"/artists/[id]/photo">) {
  await connection();
  const { id } = await params;
  const path = isListingId(id) ? await readPhotoPath(id) : null;
  if (!path) return new Response(null, { status: 404, headers: HEADERS });

  // A photo never changes under its name, so a browser that has it is told to use its copy.
  const version = `"${photoVersion(path)}"`;
  const headers = { ...HEADERS, ETag: version };
  if (request.headers.get("If-None-Match")?.includes(version)) {
    return new Response(null, { status: 304, headers });
  }

  const { data: photo, error } = await createAdminClient()
    .storage.from(ARTIST_PHOTO_BUCKET)
    .download(path);
  if (error) {
    console.error(`The photo of artist listing ${id} can't be read:`, error.message);
    return new Response(null, { status: 404, headers: HEADERS });
  }
  return new Response(photo, { headers: { ...headers, "Content-Type": contentType(path) } });
}

const HEADERS = {
  // The browser keeps the photo, but asks here each time before it shows it.
  "Cache-Control": "private, no-cache",
  // Not in image searches, which would go on showing it after the listing is hidden.
  "X-Robots-Tag": "noindex",
};

async function readPhotoPath(id: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("artist_listings")
    .select("photo_path")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(`Reading artist listing ${id} failed: ${error.code} ${error.message}`);
  }
  return (data as { photo_path: string | null } | null)?.photo_path ?? null;
}

/** By the name's ending, which the database checks: whatever was uploaded is only ever a picture. */
function contentType(path: string): string {
  const ending = path.slice(path.lastIndexOf(".") + 1);
  return `image/${ending === "jpg" ? "jpeg" : ending}`;
}
