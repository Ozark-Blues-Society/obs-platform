-- op-kbou4.8: three classifieds categories, and Member Connect for members only (decision 0041,
-- which changes docs/spec/board-decisions.md §7). Until now there were five, all of them public
-- (20261126210923_listings.sql).
--
--   - Musicians Wanted / Available and Gear: everyone reads their live listings, visitors included.
--     The first keeps its stored name, musicians_wanted.
--   - Member Connect: only members with an active membership read its live listings. As in every
--     category, posters still read their own and moderators read them all.
--   - Merch and Street Team go. Their listings move, Merch to Gear and Street Team to Member
--     Connect, and nothing else about them changes: not the status, the dates or the revision.
--
-- Posting stays as it was: an active membership, at any level, in every category.
--
-- The photos follow without a change here. The Storage policy "Anyone sees the photos of listings
-- they can read" looks for the listing as the person asking, so under the policies below.

-- ALTER COLUMN ... TYPE, to the type it already has, because it runs no triggers. An UPDATE would:
-- check_listing_change() would take the new category for an edit by the poster, and send every
-- listing it moved back to the moderators.
alter table public.listings
  alter column category type public.listing_category using (
    case category
      when 'merch' then 'gear'
      when 'street_team' then 'member_connect'
      else category
    end
  );

-- An enum can't lose a value, and a new type in its place would break the database connections that
-- are already open (their cached plans name the old one). So the two names stay in the type, and no
-- listing can use them.
alter table public.listings
  add constraint listings_category check (
    category in ('musicians_wanted', 'gear', 'member_connect')
  );
comment on type public.listing_category is
  'A classifieds listing''s category. merch and street_team are retired (decision 0041): the '
  'listings_category check refuses them.';

-- Both policies name the public categories rather than Member Connect, so a category added later
-- is for members until a migration opens it.
alter policy "Visitors read live listings" on public.listings
  rename to "Visitors read live listings in the public categories";
alter policy "Visitors read live listings in the public categories" on public.listings
  using (
    status = 'live'
    and expires_at > now()
    and category in ('musicians_wanted', 'gear')
  );

-- Signed in isn't enough for Member Connect: someone whose membership has ended, or who never
-- paid, reads what a visitor reads.
alter policy "Members read live listings and their own; moderators read all" on public.listings
  using (
    (
      status = 'live'
      and expires_at > now()
      and (category in ('musicians_wanted', 'gear') or (select private.has_active_membership()))
    )
    or profile_id = (select auth.uid())
    or (select private.moderates_listings())
  );

comment on table public.listings is
  'Classifieds listings (backlog K-*). Everyone reads the live listings in the public categories, '
  'and active members those in Member Connect too; active members submit listings, which wait for '
  'a moderator; posters manage their own; moderators change the status.';
comment on column public.listings.category is
  'musicians_wanted (Musicians Wanted / Available) and gear are public. member_connect is for '
  'members with an active membership (decision 0041).';
