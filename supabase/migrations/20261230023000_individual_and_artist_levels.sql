-- Individual, Artist and Sponsor are the membership levels (op-kbou4.1, decision 0041):
--   - Artist replaces Band. The value is renamed, so every member, payment, rate and file at Band
--     is at Artist, and nothing about them changes.
--   - Business is no longer offered. Its members become Individual, for the time they've paid for.
--
-- Run it with the deploy that knows the new levels, before the deploy rather than after. Code that
-- doesn't know a member's level treats them as having none, so in between, Artist members can't
-- open what's for members, and nothing is opened to anyone else.

alter type public.membership_level rename value 'band' to 'artist';

-- Postgres can't remove a value from an enum, and the record of the mapping's changes below keeps
-- the level a rate had. So 'business' stays in the type, and the checks at the end keep it out of
-- everything that decides what a member gets.
comment on type public.membership_level is
  'individual, artist or sponsor. business is no longer offered (decision 0041): only '
  'zeffy_level_mapping_changes may still hold it.';

update public.profiles set level = 'individual' where level = 'business';

-- A payment's level is the one it gave the member, so it follows the member's. The amount stays, and
-- Zeffy keeps the record of what was bought.
update public.payments set level = 'individual' where level = 'business';

-- A payment at the Business rate now waits on the review list, as any rate that isn't mapped does,
-- so an administrator decides. The trigger records the removal, with no administrator's name.
delete from public.zeffy_level_mappings where level = 'business';

-- A file for Business members is for Sponsor members now: that opens it to nobody below Business,
-- and never leaves it for nobody. The website reads older pages, posts and events the same way
-- (RETIRED_LEVELS in sanity/schemas/options.ts).
update public.member_files
set levels = array_remove(levels, 'business')
  || case when 'sponsor' = any (levels)
       then '{}'::public.membership_level[]
       else array['sponsor']::public.membership_level[]
     end
where 'business' = any (levels);

alter table public.profiles
  add constraint profiles_level_offered check (level <> 'business');
alter table public.payments
  add constraint payments_level_offered check (level <> 'business');
alter table public.zeffy_level_mappings
  add constraint zeffy_level_mappings_level_offered check (level <> 'business');
alter table public.member_files
  add constraint member_files_levels_offered check (not ('business' = any (levels)));
