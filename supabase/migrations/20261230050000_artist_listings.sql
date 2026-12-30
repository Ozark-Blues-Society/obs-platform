-- Artist listings: what an Artist member puts in the public Artist Directory (decision 0041, item
-- 5). They fill it in on My Account: their act's name, a photo, contact details, a website and
-- social links.
--
-- A listing is in the directory only while all of this holds:
--   - its member's membership is active and at the Artist level. That's asked of their profile each
--     time someone reads, never copied here, so a membership that ends takes the listing down by
--     itself, and a renewal brings it back;
--   - it's filled in: an act name, and at least one way to reach the act (an email address, a phone
--     number, a website or a social link);
--   - its member hasn't opted out;
--   - no administrator has hidden it.
--
-- Who can do what:
--   - Everyone, visitors included, reads the listings in the directory: what the artist wrote and
--     the photo, and nothing else about the member.
--   - An active Artist member adds their one listing. They read it, change it, opt out and opt back
--     in at any time, whatever has happened to their membership since: it's theirs, and the public
--     doesn't see it. They can't show a listing an administrator has hidden.
--   - Administrators read every listing, and hide or show it, but don't change what it says.
--
-- The service role gets nothing: no server code uses it here. The listing goes with its member's
-- profile (on delete cascade), and the photo with the rest of their folder (delete_former_member()).

create table public.artist_listings (
  id uuid primary key default gen_random_uuid(),
  -- One each.
  profile_id uuid not null unique default auth.uid()
    references public.profiles (id) on delete cascade,
  -- Null until the artist has filled in the listing: they can opt out before they do.
  act_name text check (char_length(act_name) <= 100 and btrim(act_name) <> ''),
  -- The photo's object in the listing-photos bucket: "<profile_id>/<random uuid>.<jpg|png|webp>",
  -- in the artist's own folder, so a listing can't make someone else's upload public.
  photo_path text unique check (
    photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
    and split_part(photo_path, '/', 1) = profile_id::text
  ),
  contact_email text check (
    char_length(contact_email) <= 254 and contact_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  ),
  contact_phone text check (char_length(contact_phone) <= 40 and btrim(contact_phone) <> ''),
  -- Web addresses, so a link in the directory can only ever go to a website (no javascript: link).
  website text check (char_length(website) <= 300 and website ~ '^https?://\S+$'),
  -- Up to five, one on each line.
  social_links text check (
    char_length(social_links) <= 1500 and social_links ~ '^https?://\S+(\nhttps?://\S+){0,4}$'
  ),
  opted_out boolean not null default false,
  -- Set while an administrator hides the listing: since when, and who hid it (the trigger below).
  hidden_at timestamptz,
  hidden_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Everything the directory asks of the listing itself. What it asks of the membership depends on
  -- the time, so the policies below ask that.
  ready boolean not null generated always as (
    act_name is not null
    and num_nonnulls(contact_email, contact_phone, website, social_links) > 0
    and not opted_out
    and hidden_at is null
  ) stored
);

comment on table public.artist_listings is
  'Artist members'' listings for the public Artist Directory (decision 0041). In the directory only '
  'while ready and the membership is active at the Artist level (private.is_active_artist()).';
comment on column public.artist_listings.social_links is
  'Web addresses of the act''s social pages, up to five, one on each line.';
comment on column public.artist_listings.opted_out is
  'The artist doesn''t want to be in the directory. They change it on My Account.';
comment on column public.artist_listings.ready is
  'Filled in, not opted out and not hidden. Not the whole rule: the membership counts too.';

alter table public.artist_listings enable row level security;

-- Visitors get the columns of the listing itself. Signed-in people share one role, so the owner's
-- and the administrators' extra columns are theirs too; in the listings they can read of others,
-- opted_out is false and hidden_at null. hidden_by and created_at are for whoever looks in the
-- database.
revoke all on table public.artist_listings from anon, authenticated;
grant select (id, act_name, photo_path, contact_email, contact_phone, website, social_links)
  on table public.artist_listings to anon;
grant select (
  id, profile_id, act_name, photo_path, contact_email, contact_phone, website, social_links,
  opted_out, hidden_at
) on table public.artist_listings to authenticated;
grant insert (
  act_name, photo_path, contact_email, contact_phone, website, social_links, opted_out
) on table public.artist_listings to authenticated;
grant update (
  act_name, photo_path, contact_email, contact_phone, website, social_links, opted_out, hidden_at
) on table public.artist_listings to authenticated;

-- Whether this member's membership is active at the Artist level, now. Visitors can't read
-- profiles, so it runs with its owner's rights. It's in private, which the Data API doesn't expose:
-- nobody can ask it about a member.
create function private.is_active_artist(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where profiles.id = p_profile_id
      and profiles.level = 'artist'
      and profiles.expires_at > now()
  );
$$;

revoke all on function private.is_active_artist(uuid) from public;
grant execute on function private.is_active_artist(uuid) to anon, authenticated;

create policy "Visitors read the Artist Directory"
  on public.artist_listings
  for select
  to anon
  using (ready and private.is_active_artist(profile_id));

create policy "Members read the directory and their own; administrators read all"
  on public.artist_listings
  for select
  to authenticated
  using (
    (ready and private.is_active_artist(profile_id))
    or profile_id = (select auth.uid())
    or (select private.has_role('admin'))
  );

create policy "Active Artist members add their listing"
  on public.artist_listings
  for insert
  to authenticated
  with check (
    profile_id = (select auth.uid())
    and (select private.is_active_artist((select auth.uid())))
  );

create policy "Artists change their own listing; administrators change any"
  on public.artist_listings
  for update
  to authenticated
  using (profile_id = (select auth.uid()) or (select private.has_role('admin')))
  with check (profile_id = (select auth.uid()) or (select private.has_role('admin')));

-- Which columns each of them changes: artists and administrators are the same database role, so
-- row level security can't tell their changes apart. SECURITY INVOKER, so current_user is the
-- caller's role.
create function private.check_artist_listing_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if old.profile_id is distinct from (select auth.uid())
      and (
        new.act_name, new.photo_path, new.contact_email, new.contact_phone, new.website,
        new.social_links, new.opted_out
      ) is distinct from (
        old.act_name, old.photo_path, old.contact_email, old.contact_phone, old.website,
        old.social_links, old.opted_out
      )
    then
      raise exception 'only the artist can change what their listing says'
        using errcode = '42501';
    end if;
    if new.hidden_at is distinct from old.hidden_at and not private.has_role('admin') then
      raise exception 'only administrators can hide or show a listing' using errcode = '42501';
    end if;
  end if;

  -- Whoever hides it is on record, at the time it happened, whatever the request says.
  if new.hidden_at is null then
    new.hidden_by := null;
  elsif old.hidden_at is null then
    new.hidden_at := now();
    new.hidden_by := (select auth.uid());
  else
    new.hidden_at := old.hidden_at;
  end if;
  return new;
end;
$$;

revoke all on function private.check_artist_listing_change() from public;

create trigger check_artist_listing_change
  before update on public.artist_listings
  for each row
  execute function private.check_artist_listing_change();

-- The photos share the classifieds' private bucket (20261126210923_listings.sql): its policies let
-- an active member upload into their own folder, see what's there and remove what no classifieds
-- listing shows, and a former member's folder is emptied when their account is deleted. This adds
-- who else sees an artist's photo: whoever can read the listing that shows it (the subquery runs
-- under the policies above).
create policy "Anyone sees the photos of artist listings they can read"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'listing-photos'
    and exists (
      select 1 from public.artist_listings where artist_listings.photo_path = objects.name
    )
  );
