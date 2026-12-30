-- A classifieds listing shows up to three photos, 10 MB together (decision 0041, item 7; task
-- op-kbou4.9). It had one, in photo_path and photo_version (20261126210923_listings.sql). Both
-- columns become lists here, photo_paths and photo_versions, in the order the poster chose. A
-- listing that has a photo keeps it, and nothing goes back to the moderators.
--
-- K-1's rules for the photo now hold for each one:
--   - It's in the poster's own folder, so a listing can't show (and make public) someone else's
--     upload.
--   - It's in Storage before the listing names it, and the listing keeps the version of its object.
--     It shows only while the object is still that version: one replaced since stops showing,
--     and the listing's other photos stay.
--   - Whoever can read the listing sees it, and nobody else but its uploader.
--   - It goes with one listing, so a listing's deletion never takes a photo another still shows.
--   - A poster who adds, swaps or takes away a photo sends the listing back to the moderators.
--
-- Run it just before the deploy: the website's code before it asks for photo_path.

-- These name the old columns, so they come back below for the new ones.
drop policy "Anyone sees the photos of listings they can read" on storage.objects;
drop policy "Members remove their unused listing photos" on storage.objects;
drop trigger pin_listing_photo on public.listings;
drop function private.pin_listing_photo();

-- Changing a column's type runs no triggers, so every listing keeps its status and revision. A
-- renamed column keeps its privileges: members write photo_paths, never photo_versions.
alter table public.listings
  drop constraint listings_photo_path,
  drop constraint listings_photo_path_key,
  alter column photo_path type text[]
    using case when photo_path is null then '{}' else array[photo_path] end,
  alter column photo_version type text[]
    using case when photo_path is null then '{}' else array[photo_version] end;
alter table public.listings rename column photo_path to photo_paths;
alter table public.listings rename column photo_version to photo_versions;

-- Whether a listing of p_profile_id's can show these photos: at most three, each in their own folder
-- under a name like the ones the site makes, and none twice. A list inside the list is refused.
create function private.can_be_listing_photos(p_photo_paths text[], p_profile_id uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(p_photo_paths) <= 3
    and coalesce(array_ndims(p_photo_paths), 1) = 1
    and count(distinct photo.path) = cardinality(p_photo_paths)
    and coalesce(
      bool_and(photo.path ~ ('^' || p_profile_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
      true
    )
  from unnest(p_photo_paths) as photo (path);
$$;

-- Whoever changes a listing runs its check: members, and the server code that expires listings.
revoke all on function private.can_be_listing_photos(text[], uuid) from public;
grant execute on function private.can_be_listing_photos(text[], uuid)
  to authenticated, service_role;

alter table public.listings
  alter column photo_paths set default '{}',
  alter column photo_paths set not null,
  alter column photo_versions set default '{}',
  alter column photo_versions set not null,
  add constraint listings_photo_paths check (
    private.can_be_listing_photos(photo_paths, profile_id)
  );

comment on column public.listings.photo_paths is
  'The listing''s photos, up to three, in the poster''s order: their objects in the listing-photos '
  'bucket, each "<profile_id>/<random uuid>.<jpg|png|webp>".';
comment on column public.listings.photo_versions is
  'The version of each photo''s object (storage.objects.version), in the order of photo_paths, when '
  'the listing was submitted or its photos changed, set by a trigger. A photo shows only while its '
  'object is that version.';
comment on column public.listings.revision is
  'Counts the versions of what the poster wrote: 1 when submitted, one more with each change to '
  'the category, title, details, price, photos or contact preference (set by a trigger, which '
  'ignores anything else written to it). Moderators approve or reject only the revision they saw.';

-- As before, for the photos instead of the photo. CREATE OR REPLACE keeps the function's privileges
-- and its trigger.
create or replace function private.check_listing_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  details_changed boolean :=
    (new.category, new.title, new.body, new.price, new.photo_paths, new.contact_pref)
    is distinct from
    (old.category, old.title, old.body, old.price, old.photo_paths, old.contact_pref);
  moderation_changed boolean :=
    (new.status, new.reject_reason) is distinct from (old.status, old.reject_reason);
begin
  if current_user = 'authenticated' then
    if details_changed and old.profile_id is distinct from (select auth.uid()) then
      raise exception 'only the poster can change what a listing says'
        using errcode = '42501';
    end if;
    if moderation_changed and not private.moderates_listings() then
      raise exception 'only moderators can change a listing''s status'
        using errcode = '42501';
    end if;
  end if;

  new.revision := old.revision + case when details_changed then 1 else 0 end;

  if details_changed and not moderation_changed then
    new.status := 'pending';
  end if;

  if new.status is distinct from old.status then
    if new.status = 'live' then
      new.approved_at := now();
      new.expires_at := now() + interval '60 days';
      new.reject_reason := null;
    elsif new.status = 'pending' then
      new.approved_at := null;
      new.expires_at := null;
      new.reject_reason := null;
    end if;
  end if;
  return new;
end;
$$;

-- The photos must be in Storage already, 10 MB together at most, and on no other listing. The
-- listing keeps each one's version (see the top of this file). The same photos saved again keep the
-- versions they had: a photo replaced after review mustn't come back unreviewed. Any other list is
-- looked up afresh, and check_listing_change sends it to the moderators.
-- SECURITY INVOKER: posters find their photos through their own folder's Storage policy.
create function private.pin_listing_photos()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  photos_found integer;
  total_bytes bigint;
begin
  if tg_op = 'UPDATE' and new.photo_paths is not distinct from old.photo_paths then
    return new;
  end if;

  -- A member's changes to their photos take turns, so two at once can't both use the same photo.
  perform pg_advisory_xact_lock(hashtextextended('listing-photos ' || new.profile_id::text, 0));
  if exists (
    select 1 from public.listings
    where listings.id <> new.id and listings.photo_paths && new.photo_paths
  ) then
    raise exception 'another listing shows one of these photos' using errcode = '23505';
  end if;

  -- Storage writes down an object's size when it arrives.
  select
    count(*),
    coalesce(array_agg(objects.version order by photo.place), '{}'),
    sum((objects.metadata ->> 'size')::bigint)
  into photos_found, new.photo_versions, total_bytes
  from unnest(new.photo_paths) with ordinality as photo (path, place)
  join storage.objects
    on objects.bucket_id = 'listing-photos' and objects.name = photo.path;
  if photos_found < cardinality(new.photo_paths) then
    raise exception 'upload the photos before adding them to a listing' using errcode = '23503';
  end if;
  if total_bytes > 10485760 then
    raise exception 'a listing''s photos can be 10 MB together' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.pin_listing_photos() from public;

create trigger pin_listing_photos
  before insert or update of photo_paths on public.listings
  for each row
  execute function private.pin_listing_photos();

-- As in K-1: a photo is visible to whoever can read a listing that shows it (the subquery runs under
-- the listings policies) while its object is still the version that listing keeps, and to its
-- uploader. Its uploader may remove it once no listing shows it.
create policy "Anyone sees the photos of listings they can read"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'listing-photos'
    and (
      exists (
        select 1
        from public.listings,
          unnest(listings.photo_paths, listings.photo_versions) as photo (path, version)
        where photo.path = objects.name and photo.version = objects.version
      )
      or (storage.foldername(name))[1] = (select auth.uid())::text
    )
  );

create policy "Members remove their unused listing photos"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (
      select 1 from public.listings where objects.name = any (listings.photo_paths)
    )
  );

-- As before (20261221213500_delete_expired_listings.sql), noting every photo of each listing it
-- deletes. CREATE OR REPLACE keeps the function's privileges.
create or replace function public.delete_expired_listings(p_now timestamptz)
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
    returning photo_paths
  ),
  noted as (
    insert into public.listing_photo_deletions (photo_path)
    select unnest(photo_paths) from deleted
    -- Noted already: one photo's leftover note mustn't stop the other listings' deletion.
    on conflict (photo_path) do nothing
  )
  select count(*)::integer from deleted;
$$;
