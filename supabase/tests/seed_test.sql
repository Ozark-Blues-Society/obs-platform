-- The seed (supabase/seed.sql, generated from scripts/fixtures/) loads the fixture members as
-- working sign-ins, with their profiles and staff roles, their classifieds listings, their artist
-- listings and a venue director's link, plus the Zeffy level mapping (lib/zeffy/level-mapping.ts):
-- the Society's membership form as built, with its real ids (decision 0026). `supabase db reset`
-- applies the seed. Fixture member ids start 00000000-0000-4000-8100-, listing ids
-- 00000000-0000-4000-8200-, artist listing ids 00000000-0000-4000-8300-.
begin;
select plan(13);

select is(
  (select count(*)::int from auth.users where id::text like '00000000-0000-4000-8100-%'),
  40,
  'the seed creates the 40 fixture members'
);

select is(
  (
    select count(*)::int
    from auth.identities
    where provider = 'email' and user_id::text like '00000000-0000-4000-8100-%'
  ),
  40,
  'every fixture member has an email identity'
);

select ok(
  (
    select bool_and(email_confirmed_at is not null and email like '%@example.com')
    from auth.users
    where id::text like '00000000-0000-4000-8100-%'
  ),
  'every fixture member has a confirmed @example.com address'
);

select ok(
  (
    select bool_and(encrypted_password = extensions.crypt('obs-local-dev', encrypted_password))
    from auth.users
    where id::text like '00000000-0000-4000-8100-%'
  ),
  'every fixture member signs in with the documented local password'
);

select is(
  (select count(*)::int from public.profiles where id::text like '00000000-0000-4000-8100-%'),
  40,
  'every fixture member has a profile'
);

select ok(
  (
    select bool_and(
      p.email = u.email
      and p.first_name is not null
      and p.level is not null
      and p.status is not null
      and p.joined_at < p.expires_at
    )
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id::text like '00000000-0000-4000-8100-%'
  ),
  'every fixture profile has the member''s address, name and membership dates'
);

select is(
  (
    select count(distinct (level, status))::int
    from public.profiles
    where id::text like '00000000-0000-4000-8100-%'
  ),
  9,
  'the fixture profiles cover every level and status'
);

select results_eq(
  $$
    select p.email, r.role::text
    from public.user_roles r
    join public.profiles p on p.id = r.profile_id
    where p.id::text like '00000000-0000-4000-8100-%'
    order by r.role
  $$,
  $$
    values
      ('avery.collins@example.com', 'admin'),
      ('jordan.ellis@example.com', 'membership_manager'),
      ('dale.ramsey@example.com', 'moderator'),
      ('morgan.hale@example.com', 'editor')
  $$,
  'each staff role belongs to the fixture member the README names'
);

select results_eq(
  $$
    select count(*)::int, count(distinct category)::int, count(distinct status)::int
    from public.listings
    where id::text like '00000000-0000-4000-8200-%'
  $$,
  $$ values (13, 3, 4) $$,
  'the seed adds the 13 fixture listings, covering every category and status'
);

-- Compared with when the seed was loaded, not now(): the shared stack keeps its seed for days, and
-- a live fixture listing ends 4 days after loading. One fixture listing is created 0 days before
-- loading, so the newest created_at is the load time.
select ok(
  (
    select bool_and(
      case
        when status in ('live', 'expired') then
          expires_at = approved_at + interval '60 days'
          and (status = 'live') = (expires_at > seeded.at)
        else approved_at is null and expires_at is null
      end
    )
    from public.listings,
      (
        select max(created_at) as at
        from public.listings
        where id::text like '00000000-0000-4000-8200-%'
      ) as seeded
    where id::text like '00000000-0000-4000-8200-%'
  ),
  'approved fixture listings run 60 days from approval; only the live ones were running when loaded'
);

select results_eq(
  $$
    select m.campaign_id, m.rate_id, m.level::text
    from public.zeffy_level_mappings m
    -- By rate, so rows the e2e tests add under the same campaign (and remove) don't count.
    where m.rate_id in (
      'a0ec29d4-ba56-470f-972c-1ab3b514c19a',
      '174f24de-2cf7-4760-8292-e40f83555c45',
      -- The form's Business rate: no longer offered, so mapped to nothing (decision 0041).
      '556b6feb-3c73-42c8-8eba-a30e2180c045'
    )
    order by m.level
  $$,
  $$
    values
      ('902707e5-1b71-4bad-b582-6a6e1f7d9604', 'a0ec29d4-ba56-470f-972c-1ab3b514c19a', 'individual'),
      ('902707e5-1b71-4bad-b582-6a6e1f7d9604', '174f24de-2cf7-4760-8292-e40f83555c45', 'artist')
  $$,
  'the seed maps the Zeffy membership form''s Individual and Artist rates, and not its Business rate'
);

select results_eq(
  $$
    select p.email, d.venue_id, a.email
    from public.venue_directors d
    join public.profiles p on p.id = d.profile_id
    left join public.profiles a on a.id = d.created_by
    where p.id::text like '00000000-0000-4000-8100-%'
  $$,
  $$ values ('grace.holloway@example.com', 'fixture-venue-riverside-tap', 'avery.collins@example.com') $$,
  'the fixture venue director directs the fixture venue the README names, linked by the administrator'
);

-- As the directory page reads it.
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select results_eq(
  $$
    select act_name
    from public.artist_listings
    where id::text like '00000000-0000-4000-8300-%'
    order by id
  $$,
  $$ values ('Night Owls'), ('The Ruth Abbott Trio'), ('Chris Price, solo guitar') $$,
  'a visitor sees three of the fixture artist listings, not the opted-out, hidden or lapsed ones'
);
reset role;

select * from finish();
rollback;
