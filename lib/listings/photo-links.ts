import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "listing-photos";

/** How long a link works: the pages make new ones for each visit, and a full queue takes a while. */
const LINK_SECONDS = 60 * 60;

/** A listing's photos as the listings table keeps them, in the poster's order. */
export type PhotoColumns = {
  photo_paths: string[];
  /** The version of each photo that the listing keeps, or null when Storage gave it none. */
  photo_versions: (string | null)[];
};

/**
 * A short-lived link to each of a listing's photos, made as whoever `supabase` is signed in as. It's
 * signed for the version the listing keeps, so moderators see exactly what goes live: a photo
 * replaced in Storage since has no link, and is null here, as is one Storage didn't answer for.
 */
export async function signListingPhotos(
  supabase: SupabaseClient,
  { photo_paths, photo_versions }: PhotoColumns,
): Promise<(string | null)[]> {
  const storage = supabase.storage.from(BUCKET);
  return Promise.all(
    photo_paths.map(async (path, index) => {
      const versionId = photo_versions[index];
      // Without a version, Storage would sign whatever is there now.
      if (!versionId) return null;
      const { data } = await storage.createSignedUrl(path, LINK_SECONDS, { versionId });
      return data?.signedUrl ?? null;
    }),
  );
}
