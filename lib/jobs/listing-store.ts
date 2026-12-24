// The daily jobs' classifieds data in Supabase
// (supabase/migrations/20261127221430_listing_expiry.sql and
// 20261221213500_delete_expired_listings.sql), through a client with the service role: the functions,
// listing_reminders and listing_photo_deletions are for server code only. lib/supabase/admin.ts
// makes that client.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { DueListingReminder, ListingStore } from "./listings";

const BUCKET = "listing-photos";

/**
 * How many photos deletePhotos() deletes at a time: far more than come due in a day. The request
 * that deletes their notes names each path in its address, which the Data API limits to 8 KB.
 */
const PHOTOS_AT_A_TIME = 50;

function failure(what: string, error: { code?: string; message: string }): Error {
  return new Error(`${what}: ${error.code ? `${error.code} ` : ""}${error.message}`);
}

export function createListingStore(supabase: SupabaseClient): ListingStore {
  return {
    async expire(now) {
      const { data, error } = await supabase.rpc("expire_listings", { p_now: now.toISOString() });
      if (error) throw failure("expire_listings", error);
      if (typeof data !== "number") throw new Error("expire_listings returned no count");
      return data;
    },

    async dueReminders(now) {
      const { data, error } = await supabase.rpc("due_listing_reminders", {
        p_now: now.toISOString(),
      });
      if (error) throw failure("due_listing_reminders", error);
      return ((data ?? []) as Record<string, unknown>[]).map((row): DueListingReminder => {
        const { listing_id, expires_at, title, email, first_name } = row;
        if (
          typeof listing_id !== "string" ||
          typeof expires_at !== "string" ||
          typeof title !== "string" ||
          typeof email !== "string"
        ) {
          throw new Error(
            `due_listing_reminders returned a row it shouldn't: ${String(listing_id)}`,
          );
        }
        return {
          listingId: listing_id,
          expiresAt: expires_at,
          title,
          email,
          firstName: typeof first_name === "string" ? first_name : null,
        };
      });
    },

    async deleteExpired(now) {
      const { data, error } = await supabase.rpc("delete_expired_listings", {
        p_now: now.toISOString(),
      });
      if (error) throw failure("delete_expired_listings", error);
      if (typeof data !== "number") throw new Error("delete_expired_listings returned no count");
      return data;
    },

    async deletePhotos() {
      const { data, error } = await supabase
        .from("listing_photo_deletions")
        .select("photo_path")
        .order("listing_deleted_at")
        .limit(PHOTOS_AT_A_TIME);
      if (error) throw failure("Reading listing_photo_deletions", error);
      const paths = data.map((row) => row.photo_path as string);
      if (paths.length === 0) return 0;

      // Storage skips a photo that's gone already, so deleting one again is no error.
      const { error: storageError } = await supabase.storage.from(BUCKET).remove(paths);
      if (storageError) throw new Error(`Storage: ${storageError.message}`);

      const { error: noteError } = await supabase
        .from("listing_photo_deletions")
        .delete()
        .in("photo_path", paths);
      if (noteError) throw failure("Deleting from listing_photo_deletions", noteError);
      return paths.length;
    },

    async claim(reminder) {
      // INSERT ... ON CONFLICT DO NOTHING RETURNING id: no row back means another run claimed it.
      const { data, error } = await supabase
        .from("listing_reminders")
        .upsert(
          { listing_id: reminder.listingId, expires_at: reminder.expiresAt },
          { onConflict: "listing_id,expires_at", ignoreDuplicates: true },
        )
        .select("id");
      if (error) throw failure("Claiming in listing_reminders", error);
      const id = (data as { id: unknown }[] | null)?.[0]?.id;
      return typeof id === "number" ? id : null;
    },

    async markSent(claimId, providerId, sentAt) {
      const { error } = await supabase
        .from("listing_reminders")
        .update({ sent_at: sentAt.toISOString(), provider_id: providerId })
        .eq("id", claimId);
      if (error) throw failure("Recording in listing_reminders", error);
    },

    async release(claimId) {
      const { error } = await supabase.from("listing_reminders").delete().eq("id", claimId);
      if (error) throw failure("Deleting from listing_reminders", error);
    },
  };
}
