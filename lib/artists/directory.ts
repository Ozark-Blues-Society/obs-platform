import "server-only";
import { connection } from "next/server";
import { createVisitorClient } from "@/lib/supabase/visitor";
import { artistPhotoPath, type DirectoryArtist } from "./directory-state";

// Reads for the public Artist Directory (decision 0041). Not a Server Function file: anyone can call
// those, so keep this one free of "use server".

type Row = {
  id: string;
  act_name: string;
  photo_path: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  social_links: string | null;
};

/**
 * The listings in the directory, by act name. They're read as a visitor, whoever is asking: row level
 * security also shows an artist their own listing when it isn't in the directory, and administrators
 * every one. It decides which are in it, each time: the ones filled in, whose artist's membership is
 * active and who hasn't opted out, and which no administrator has hidden
 * (supabase/migrations/20261230050000_artist_listings.sql). Throws if they can't be read.
 */
export async function listArtists(): Promise<DirectoryArtist[]> {
  await connection();
  const { data, error } = await createVisitorClient()
    .from("artist_listings")
    .select("id, act_name, photo_path, contact_email, contact_phone, website, social_links")
    .order("id");
  if (error) throw new Error(`Reading the Artist Directory failed: ${error.code} ${error.message}`);
  return ((data ?? []) as Row[])
    .map((row) => ({
      id: row.id,
      actName: row.act_name,
      photo: row.photo_path && artistPhotoPath(row.id, row.photo_path),
      contactEmail: row.contact_email,
      contactPhone: row.contact_phone,
      website: row.website,
      socialLinks: row.social_links?.split("\n") ?? [],
    }))
    .sort((a, b) => a.actName.localeCompare(b.actName, "en", { numeric: true }));
}
