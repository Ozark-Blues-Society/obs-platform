-- Classifieds listings are deleted 30 days after they come down, with their photos (decision 0029,
-- item 3: the privacy policy promises it). K-4's expiry (20261127221430_listing_expiry.sql) only
-- marks them expired. Builds on it and on K-1's listings (20261126210923_listings.sql).
--
-- The daily job (lib/jobs/listings.ts), with the service role:
--   1. calls delete_expired_listings(now), which deletes the expired listings whose 30 days are
--      over and notes their photos in listing_photo_deletions, in one statement, so no photo is
--      forgotten. The listings' reminders and the records of the messages sent to their posters go
--      with them (on delete cascade).
--   2. deletes the photos noted there through the Storage API, then their notes. SQL can't delete
--      a photo: Storage refuses it, because the file itself would stay behind. A photo that
--      couldn't be deleted keeps its note, so the next run tries again. Meanwhile only its poster
--      can see it, because no listing shows it (K-1's Storage policies).
--
-- Days count on the Society's calendar, in Central Time (America/Chicago), as for the reminders: a
-- listing that came down on November 2 is deleted on December 2, whatever time of day the job runs.
-- A run that was missed catches up the next day.
--
-- Until then its poster can renew it (renew_listing(), decision 0018). A renewal and the deletion
-- at the same moment can't both happen: each locks the listing's row, and the second to get it
-- finds the listing live again, or gone.
--
-- Only expired listings go. A pending or rejected one, which includes any a moderator took down,
-- stays until its poster removes it.

create table public.listing_photo_deletions (
  -- The photo's object in the listing-photos bucket: the deleted listing's photo_path.
  photo_path text primary key,
  listing_deleted_at timestamptz not null default now()
);

comment on table public.listing_photo_deletions is
  'Photos of deleted classifieds listings that the daily job still has to delete from Storage '
  '(decision 0029). A row goes once its photo has. Server code with the service role only.';

alter table public.listing_photo_deletions enable row level security;

-- No policies, and no privileges for visitors or members: only the service role, which bypasses
-- row level security, reads and writes these rows. Supabase's default privileges give anon and
-- authenticated everything on new tables in public, so take that back.
revoke all on table public.listing_photo_deletions from anon, authenticated;
grant select, insert, update, delete on table public.listing_photo_deletions to service_role;

-- Deletes the listings that came down 30 days or more before p_now and notes their photos (see the
-- top of this file). Returns how many listings it deleted.
create function public.delete_expired_listings(p_now timestamptz)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with deleted as (
    delete from public.listings
    where status = 'expired'
      and (p_now at time zone 'America/Chicago')::date
        - (expires_at at time zone 'America/Chicago')::date >= 30
    returning photo_path
  ),
  noted as (
    insert into public.listing_photo_deletions (photo_path)
    select photo_path from deleted where photo_path is not null
    -- Noted already: one photo's leftover note mustn't stop the other listings' deletion.
    on conflict (photo_path) do nothing
  )
  select count(*)::integer from deleted;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.delete_expired_listings(timestamptz)
  from public, anon, authenticated;
grant execute on function public.delete_expired_listings(timestamptz) to service_role;
