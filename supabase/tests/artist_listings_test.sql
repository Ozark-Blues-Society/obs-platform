-- Artist listings (decision 0041, item 5): row level security and the change rules on
-- public.artist_listings, and who sees an artist's photo in Storage: only the artist. Viewing a
-- photo and signing a link to it both need SELECT on storage.objects, so the object queries below
-- stand for both.
--
-- A listing is in the public directory only while its member is an active Artist, it's filled in,
-- they haven't opted out and no administrator has hidden it. Members 01 to 10 each have a listing,
-- named for what's true of it, and only the first is in the directory.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-8b10-, and the photos' names end in 00000000-0000-4000-8b20-<member>.jpg. The
-- sections change the data as they go, so each one's expected results follow from the ones before.
begin;
select plan(72);

create function pg_temp.member(n text)
returns uuid
language sql
immutable
as $$ select ('00000000-0000-4000-8b10-0000000000' || n)::uuid; $$;

-- Where a member's photo is: in their folder.
create function pg_temp.photo(n text)
returns text
language sql
immutable
as $$ select pg_temp.member(n)::text || '/00000000-0000-4000-8b20-0000000000' || n || '.jpg'; $$;

create temporary table test_members (
  n text primary key, level public.membership_level, expires_at timestamptz
);
-- now() is the transaction's start, the same instant the policies compare against.
insert into test_members (n, level, expires_at)
values
  ('01', 'artist', now() + interval '30 days'),
  ('02', 'artist', now() + interval '30 days'),
  ('03', 'artist', now() + interval '30 days'),
  ('04', 'artist', now() - interval '1 day'),
  ('05', 'artist', now()),
  ('06', 'artist', now() + interval '30 days'),
  ('07', 'artist', now() + interval '30 days'),
  ('08', 'individual', now() + interval '30 days'),
  ('09', 'sponsor', now() + interval '30 days'),
  ('10', 'artist', null),
  -- Without a listing.
  ('11', 'artist', now() + interval '30 days'),
  ('12', 'artist', now() - interval '1 day'),
  ('13', 'individual', now() + interval '30 days'),
  -- Staff, without a membership: an administrator, and one person with every other role.
  ('14', null, null),
  ('15', null, null);

insert into auth.users (id, email)
select pg_temp.member(n), 'test.artist' || n || '@example.com' from test_members;
update public.profiles as p
set level = m.level, expires_at = m.expires_at
from test_members as m
where p.id = pg_temp.member(m.n);
insert into public.user_roles (profile_id, role)
values
  (pg_temp.member('14'), 'admin'), (pg_temp.member('15'), 'editor'),
  (pg_temp.member('15'), 'moderator'), (pg_temp.member('15'), 'membership_manager'),
  -- An Artist too, whose listing is hidden.
  (pg_temp.member('03'), 'moderator');

insert into storage.objects (bucket_id, name)
select 'listing-photos', pg_temp.photo(n) from test_members where n <= '11' or n = '13';
-- Another photo in the first one's folder, such as a classifieds listing's. Their artist listing
-- doesn't show it, so nobody else ever sees it below.
insert into storage.objects (bucket_id, name)
values ('listing-photos', pg_temp.member('01') || '/00000000-0000-4000-8b20-000000000099.jpg');

insert into public.artist_listings (
  profile_id, act_name, photo_path, contact_email, contact_phone, website, social_links, opted_out,
  hidden_at, hidden_by
)
select
  pg_temp.member(n), act_name, pg_temp.photo(n), contact_email, contact_phone, website,
  social_links, opted_out, hidden_at, case when hidden_at is not null then pg_temp.member('14') end
from (
  values
    ('01', '01 In the directory', 'booking@act.example.com', '(479) 555-0101',
      'https://act.example.com/', E'https://video.example.com/act\nhttps://photos.example.com/act',
      false, null::timestamptz),
    ('02', '02 Opted out', 'act02@example.com', null, null, null, true, null),
    ('03', '03 Hidden', 'act03@example.com', null, null, null, false, now() - interval '1 day'),
    ('04', '04 Lapsed yesterday', 'act04@example.com', null, null, null, false, null),
    ('05', '05 Ends now', 'act05@example.com', null, null, null, false, null),
    ('06', null, 'act06@example.com', null, null, null, false, null),
    ('07', '07 No way to reach the act', null, null, null, null, false, null),
    ('08', '08 Now an Individual member', 'act08@example.com', null, null, null, false, null),
    ('09', '09 Now a Sponsor member', 'act09@example.com', null, null, null, false, null),
    ('10', '10 Never paid', 'act10@example.com', null, null, null, false, null)
) as l (n, act_name, contact_email, contact_phone, website, social_links, opted_out, hidden_at);

-- What whoever is asking reads of the test members' listings, and which of their photos they see.
create function pg_temp.reads()
returns text[]
language sql
as $$
  select array_agg(coalesce(act_name, '(no name)') order by act_name nulls last)
  from public.artist_listings
  where photo_path like '00000000-0000-4000-8b10-%';
$$;
create function pg_temp.sees()
returns text[]
language sql
as $$
  select array_agg(right(name, 6) order by name)
  from storage.objects
  where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8b10-%';
$$;

-- The policies, privileges and constraints. Each policy is covered by the behaviour tests below; a
-- new one needs tests of its own.

select policies_are(
  'public', 'artist_listings',
  array[
    'Visitors read the Artist Directory',
    'Members read the directory and their own; admins read all',
    'Active Artist members add their listing',
    'Artists change their own listing; administrators change any'
  ],
  'artist_listings has only the policies tested here'
);

select table_privs_are(
  'public', 'artist_listings', role::name, array[]::text[],
  'privileges on artist_listings are per column, and nobody deletes one: ' || role
)
from unnest(array['anon', 'authenticated']) as role;

select results_eq(
  $$
    select
      r.role || ' ' || p.privilege,
      string_agg(a.attname::text collate "default", ', ' order by a.attnum)
    from unnest(array['anon', 'authenticated', 'service_role']) as r (role)
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE']) as p (privilege)
    join pg_attribute as a
      on a.attrelid = 'public.artist_listings'::regclass and a.attnum > 0 and not a.attisdropped
    where has_column_privilege(r.role, a.attrelid, a.attnum, p.privilege)
    group by r.role, p.privilege
    order by 1
  $$,
  $$
    values
      ('anon SELECT', 'id, act_name, photo_path, contact_email, contact_phone, website, social_links'),
      ('authenticated INSERT', 'act_name, photo_path, contact_email, contact_phone, website, '
        || 'social_links, opted_out'),
      ('authenticated SELECT', 'id, profile_id, act_name, photo_path, contact_email, contact_phone, '
        || 'website, social_links, opted_out, hidden_at'),
      ('authenticated UPDATE', 'act_name, photo_path, contact_email, contact_phone, website, '
        || 'social_links, opted_out, hidden_at'),
      ('service_role INSERT', 'profile_id, opted_out, opted_out_as_of'),
      ('service_role SELECT', 'profile_id, opted_out, opted_out_as_of'),
      ('service_role UPDATE', 'opted_out, opted_out_as_of')
  $$,
  'visitors read only what the artist wrote and the photo; whose listing it is, whoever hid it and '
    || 'whether it''s ready can''t be written; server code records only an artist''s answer '
    || '(artist_directory_answers_test.sql)'
);

select throws_ok(
  format(
    'insert into public.artist_listings (profile_id, %I) values (pg_temp.member(''11''), %L)',
    field, value
  ),
  '23514', null,
  'refused: ' || about
)
from (
  values
    ('act_name', '   ', 'a blank act name'),
    ('act_name', repeat('x', 101), 'an act name over 100 characters'),
    ('photo_path', pg_temp.photo('01'), 'a photo in someone else''s folder'),
    ('photo_path', pg_temp.member('11') || '/photo.gif', 'a photo under another kind of name'),
    ('contact_email', 'not an address', 'an email address without an @'),
    ('contact_phone', ' ', 'a blank phone number'),
    ('website', 'javascript:alert(1)', 'a website that isn''t a web address'),
    ('website', 'https://act.example.com/a b', 'a web address with a space'),
    ('social_links', 'javascript:alert(1)', 'a social link that isn''t a web address'),
    ('social_links', E'https://act.example.com\njavascript:alert(1)', 'one after a good link'),
    ('social_links', repeat(E'https://act.example.com\n', 5) || 'https://act.example.com',
      'a sixth social link')
) as bad (field, value, about);

select lives_ok(
  $$
    insert into public.artist_listings (profile_id, social_links)
    values (
      pg_temp.member('11'), repeat(E'https://act.example.com\n', 4) || 'https://act.example.com'
    )
  $$,
  'five social links are fine'
);
delete from public.artist_listings where profile_id = pg_temp.member('11');

select results_eq(
  $$
    insert into public.artist_listings (
      profile_id, act_name, contact_email, contact_phone, website, social_links
    )
    values
      (pg_temp.member('11'), 'Email', 'act@example.com', null, null, null),
      (pg_temp.member('12'), 'Phone', null, '(479) 555-0112', null, null),
      (pg_temp.member('13'), 'Website', null, null, 'https://act.example.com', null),
      (pg_temp.member('14'), 'Social link', null, null, null, 'https://act.example.com')
    returning act_name, ready
  $$,
  $$ values ('Email', true), ('Phone', true), ('Website', true), ('Social link', true) $$,
  'an act name and any one way to reach the act fill in a listing, without a photo'
);
delete from public.artist_listings
where act_name in ('Email', 'Phone', 'Website', 'Social link');

-- A visitor

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(
  pg_temp.reads(), array['01 In the directory'],
  'a visitor reads only the listing in the directory: none that''s opted out, hidden, unfilled, '
    || 'past its membership''s end or of another level'
);

-- Whoever sees an object can also sign a link to it that outlives the listing, so nobody else sees
-- the photo in Storage: the site makes short-lived links to it.
select is(pg_temp.sees(), null::text[], 'and sees no photo in Storage, that listing''s included');

select results_eq(
  $$
    select act_name, photo_path, contact_email, contact_phone, website, social_links
    from public.artist_listings
    where photo_path = pg_temp.photo('01')
  $$,
  $$
    values (
      '01 In the directory', pg_temp.photo('01'), 'booking@act.example.com', '(479) 555-0101',
      'https://act.example.com/', E'https://video.example.com/act\nhttps://photos.example.com/act'
    )
  $$,
  'they read what the artist put in it'
);

select throws_ok(
  format('select %I from public.artist_listings', field), '42501', null,
  'a visitor can''t read ' || field
)
from unnest(array['profile_id', 'opted_out', 'hidden_at', 'hidden_by', 'created_at', 'ready'])
  as field;

select throws_ok(statement, '42501', null, 'a visitor can''t ' || what)
from (
  values
    ('insert into public.artist_listings (act_name) values (''Act'')', 'add a listing'),
    ('update public.artist_listings set act_name = ''Act''', 'change one'),
    ('delete from public.artist_listings', 'delete one'),
    ('select private.is_active_artist(pg_temp.member(''01''))', 'ask whether someone is a member')
) as attempt (statement, what);

reset role;

-- Another member, at another level

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000013", "role": "authenticated"}';

select is(pg_temp.reads(), array['01 In the directory'], 'another member reads what a visitor does');
select is(pg_temp.sees(), array['13.jpg'], 'and sees only their own upload in Storage');

select is_empty(
  $$ update public.artist_listings set act_name = 'Changed' returning id $$,
  'another member can''t change a listing'
);

select throws_ok(
  $$ delete from public.artist_listings $$, '42501', null, 'nor delete one'
);

select throws_ok(
  $$ insert into public.artist_listings (act_name) values ('13') $$, '42501', null,
  'an Individual member can''t add a listing'
);

reset role;

-- Staff who aren't administrators

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000015", "role": "authenticated"}';

select is(
  pg_temp.reads(), array['01 In the directory'],
  'an editor, moderator and membership manager reads what a visitor does'
);

select is_empty(
  $$ update public.artist_listings set hidden_at = now() returning id $$,
  'and can''t hide a listing'
);

reset role;

-- A lapsed Artist without a listing

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000012", "role": "authenticated"}';

select throws_ok(
  $$ insert into public.artist_listings (act_name) values ('12') $$, '42501', null,
  'an Artist whose membership has ended can''t add a listing'
);

reset role;

-- An active Artist adds their listing

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000011", "role": "authenticated"}';

select throws_ok(
  $$
    insert into public.artist_listings (profile_id, act_name)
    values (pg_temp.member('13'), 'Someone else''s')
  $$,
  '42501', null,
  'an Artist can''t add a listing in someone else''s name'
);

select lives_ok(
  $$ insert into public.artist_listings (opted_out) values (true) $$,
  'an Artist can opt out before they fill anything in'
);

select results_eq(
  $$
    update public.artist_listings
    set
      act_name = '11 New', photo_path = pg_temp.photo('11'), website = 'http://act11.example.com/',
      opted_out = false
    where profile_id = pg_temp.member('11')
    returning act_name
  $$,
  array['11 New'],
  'then fill it in and opt back in'
);

select throws_ok(
  $$ insert into public.artist_listings (act_name) values ('A second one') $$, '23505', null,
  'each Artist has one listing'
);

select is(
  pg_temp.reads(), array['01 In the directory', '11 New'],
  'they read the directory and their own'
);

reset role;

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(
  pg_temp.reads(), array['01 In the directory', '11 New'],
  'their listing is in the directory at once'
);

reset role;

-- The artist opts out, and back in

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000001", "role": "authenticated"}';

select results_eq(
  $$
    update public.artist_listings set opted_out = true
    where profile_id = pg_temp.member('01')
    returning act_name
  $$,
  array['01 In the directory'],
  'an artist opts out'
);
select is(
  pg_temp.reads(), array['01 In the directory', '11 New'],
  'they still read their own listing'
);
select is(
  pg_temp.sees(), array['01.jpg', '99.jpg'], 'and see their own photos, for the form on My Account'
);

reset role;

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(pg_temp.reads(), array['11 New'], 'a visitor doesn''t');

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000001", "role": "authenticated"}';

update public.artist_listings set opted_out = false where profile_id = pg_temp.member('01');

reset role;

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(
  pg_temp.reads(), array['01 In the directory', '11 New'],
  'the listing is back once they opt back in'
);

reset role;

-- The membership ends, and is renewed. Nothing touches the listing.

update public.profiles set expires_at = now() where id = pg_temp.member('01');

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(
  pg_temp.reads(), array['11 New'], 'a membership that ends takes its listing down by itself'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000001", "role": "authenticated"}';

select results_eq(
  $$
    update public.artist_listings set contact_phone = null
    where profile_id = pg_temp.member('01')
    returning act_name
  $$,
  array['01 In the directory'],
  'an artist whose membership has ended still reads and changes their own listing'
);

reset role;

update public.profiles set level = 'individual', expires_at = now() + interval '1 year'
where id = pg_temp.member('01');

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(pg_temp.reads(), array['11 New'], 'renewing at another level doesn''t bring it back');

reset role;

update public.profiles set level = 'artist' where id = pg_temp.member('01');

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(
  pg_temp.reads(), array['01 In the directory', '11 New'],
  'renewing as an Artist brings it back by itself'
);

reset role;

-- An administrator hides a listing, and shows it again

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000014", "role": "authenticated"}';

select is(
  pg_temp.reads(),
  array[
    '01 In the directory', '02 Opted out', '03 Hidden', '04 Lapsed yesterday', '05 Ends now',
    '07 No way to reach the act', '08 Now an Individual member', '09 Now a Sponsor member',
    '10 Never paid', '11 New', '(no name)'
  ],
  'an administrator reads every listing'
);
select is(pg_temp.sees(), null::text[], 'and sees no photo in Storage either');

select throws_ok(
  format(
    'update public.artist_listings set %s where profile_id = pg_temp.member(''01'')', change
  ),
  '42501', 'only the artist can change what their listing says',
  'an administrator can''t ' || what
)
from (
  values
    ('act_name = ''Changed''', 'change an act''s name'),
    ('photo_path = null', 'take its photo off'),
    ('contact_email = null', 'change its email address'),
    ('contact_phone = ''1''', 'change its phone number'),
    ('website = null', 'change its website'),
    ('social_links = null', 'change its social links'),
    ('opted_out = true', 'opt an artist out')
) as attempt (change, what);

select results_eq(
  $$
    update public.artist_listings set hidden_at = '2001-01-01'
    where profile_id = pg_temp.member('01')
    returning hidden_at = now()
  $$,
  array[true],
  'an administrator hides a listing, as of now, whatever time the request gives'
);

select results_eq(
  $$
    update public.artist_listings set hidden_at = now()
    where profile_id = pg_temp.member('03')
    returning hidden_at = now() - interval '1 day'
  $$,
  array[true],
  'hiding a hidden listing again keeps when it was hidden'
);

reset role;

select is(
  (select hidden_by from public.artist_listings where profile_id = pg_temp.member('01')),
  pg_temp.member('14'),
  'and who hid it is on record'
);

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(pg_temp.reads(), array['11 New'], 'a visitor no longer reads it');

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000001", "role": "authenticated"}';

select throws_ok(
  $$ update public.artist_listings set hidden_at = null where profile_id = pg_temp.member('01') $$,
  '42501', 'only administrators can hide or show a listing',
  'the artist can''t show a hidden listing'
);

select results_eq(
  $$
    update public.artist_listings set act_name = '01 Changed'
    where profile_id = pg_temp.member('01')
    returning act_name, hidden_at is not null
  $$,
  $$ values ('01 Changed', true) $$,
  'they can still change what it says, and it stays hidden'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000014", "role": "authenticated"}';

update public.artist_listings set hidden_at = null where profile_id = pg_temp.member('01');

reset role;

select results_eq(
  $$
    select hidden_at, hidden_by from public.artist_listings where profile_id = pg_temp.member('01')
  $$,
  $$ values (null::timestamptz, null::uuid) $$,
  'an administrator shows it again'
);

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select is(pg_temp.reads(), array['01 Changed', '11 New'], 'and a visitor reads it again');

reset role;

-- Other staff can't show a hidden listing, their own included

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b10-000000000003", "role": "authenticated"}';

select throws_ok(
  $$ update public.artist_listings set hidden_at = null where profile_id = pg_temp.member('03') $$,
  '42501', 'only administrators can hide or show a listing',
  'a moderator can''t show their own hidden listing'
);

reset role;

-- Whoever hid it leaves

delete from auth.users where id = pg_temp.member('14');

select results_eq(
  $$
    select hidden_at is not null, hidden_by from public.artist_listings
    where profile_id = pg_temp.member('03')
  $$,
  $$ values (true, null::uuid) $$,
  'a hidden listing stays hidden once the account of whoever hid it is deleted'
);

select * from finish();
rollback;
