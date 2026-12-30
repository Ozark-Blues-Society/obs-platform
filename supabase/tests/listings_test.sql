-- Classifieds listings (backlog K-1): row level security and the change rules on public.listings,
-- and the Storage policies on the listing-photos bucket. Viewing, listing and signing a URL all
-- need SELECT on storage.objects, so the object queries below stand for what Storage lets each
-- person do with a photo.
--
-- Member Connect is for members with an active membership (decision 0041). T13 and T14, which has
-- three photos, are live in it from start to end, so each result below that leaves them out had them
-- to find.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-8930-, the listings' 00000000-0000-4000-8940- and the photos' names end in
-- 00000000-0000-4000-8950-<n>. Each listing's title starts with its number (T01...), so results
-- read as titles. Direct deletes from Storage tables are blocked by a trigger unless
-- storage.allow_delete_query is on; the tests turn it on so that only the policies decide.
--
-- The sections change the data as they go (a poster edits and deletes, a moderator approves), so
-- each section's expected results follow from the ones before it.
begin;
select plan(89);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-8930-000000000001', 'test.poster@example.com'),
  ('00000000-0000-4000-8930-000000000002', 'test.other-member@example.com'),
  ('00000000-0000-4000-8930-000000000003', 'test.lapsed@example.com'),
  ('00000000-0000-4000-8930-000000000004', 'test.ends-now@example.com'),
  ('00000000-0000-4000-8930-000000000005', 'test.never-paid@example.com'),
  ('00000000-0000-4000-8930-000000000006', 'test.moderator@example.com'),
  ('00000000-0000-4000-8930-000000000007', 'test.admin@example.com'),
  ('00000000-0000-4000-8930-000000000008', 'test.editor@example.com'),
  ('00000000-0000-4000-8930-000000000009', 'test.membership-manager@example.com'),
  ('00000000-0000-4000-8930-000000000010', 'test.no-level@example.com');

-- Memberships: only server code (the service role) or postgres can write these. now() is the
-- transaction's start, the same instant the policies compare against. The staff have no
-- membership: their roles are what count.
update public.profiles
set
  level = case id
    when '00000000-0000-4000-8930-000000000001' then 'individual'::public.membership_level
    else 'artist'
  end,
  expires_at = case id
    when '00000000-0000-4000-8930-000000000003' then now() - interval '1 day'
    when '00000000-0000-4000-8930-000000000004' then now()
    else now() + interval '30 days'
  end
where id in (
  '00000000-0000-4000-8930-000000000001', '00000000-0000-4000-8930-000000000002',
  '00000000-0000-4000-8930-000000000003', '00000000-0000-4000-8930-000000000004'
);

-- An end date without a level, which isn't a membership.
update public.profiles
set expires_at = now() + interval '30 days'
where id = '00000000-0000-4000-8930-000000000010';

insert into public.user_roles (profile_id, role)
values
  ('00000000-0000-4000-8930-000000000006', 'moderator'),
  ('00000000-0000-4000-8930-000000000007', 'admin'),
  ('00000000-0000-4000-8930-000000000008', 'editor'),
  ('00000000-0000-4000-8930-000000000009', 'membership_manager');

-- The photos of T01 (two), T02, T04 and T14 (three), and an upload of each member's that no listing
-- shows (yet). They come first: a listing's photos must be in Storage, and the listing keeps each
-- object's version.
insert into storage.objects (bucket_id, name, version)
values
  ('listing-photos', '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg', 'v1'),
  ('listing-photos', '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000002.jpg', 'v2'),
  ('listing-photos', '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000003.png', 'v3'),
  ('listing-photos', '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg', 'v7'),
  ('listing-photos', '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000004.webp', 'v4'),
  ('listing-photos', '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000006.jpg', 'v6'),
  ('listing-photos', '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000008.jpg', 'v8'),
  ('listing-photos', '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000010.jpg', 'v10'),
  ('listing-photos', '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000011.jpg', 'v11');

insert into public.listings (
  id, profile_id, category, title, body, price, photo_paths, status, reject_reason, created_at,
  approved_at, expires_at
)
values
  ('00000000-0000-4000-8940-000000000001', '00000000-0000-4000-8930-000000000001', 'gear',
    'T01 poster live', 'Tweed-style amp.', 650,
    array[
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'
    ],
    'live', null, now() - interval '11 days', now() - interval '10 days',
    now() + interval '50 days'),
  ('00000000-0000-4000-8940-000000000002', '00000000-0000-4000-8930-000000000001',
    'musicians_wanted', 'T02 poster pending', 'Bass player wanted.', null,
    array['00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000002.jpg'],
    'pending', null, now(), null, null),
  ('00000000-0000-4000-8940-000000000003', '00000000-0000-4000-8930-000000000002',
    'musicians_wanted', 'T03 other live', 'Drummer wanted.', null, '{}', 'live', null,
    now() - interval '6 days', now() - interval '5 days', now() + interval '55 days'),
  ('00000000-0000-4000-8940-000000000004', '00000000-0000-4000-8930-000000000002',
    'member_connect', 'T04 other pending', 'Poster crew.', null,
    array['00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000004.webp'],
    'pending', null, now(), null, null),
  ('00000000-0000-4000-8940-000000000005', '00000000-0000-4000-8930-000000000002',
    'member_connect', 'T05 other rejected', 'Cheap sunglasses.', 5, '{}', 'rejected',
    'Not about music or the Society.', now() - interval '2 days', null, null),
  ('00000000-0000-4000-8940-000000000006', '00000000-0000-4000-8930-000000000002', 'gear',
    'T06 other expired', 'Acoustic guitar.', 400, '{}', 'expired', null,
    now() - interval '71 days', now() - interval '70 days', now() - interval '10 days'),
  -- Live, but its 60 days ended a minute ago and the scheduled job hasn't marked it expired yet.
  ('00000000-0000-4000-8940-000000000007', '00000000-0000-4000-8930-000000000002', 'gear',
    'T07 other live past expiry', 'Drum kit.', 300, '{}', 'live', null,
    now() - interval '61 days', now() - interval '60 days 1 minute', now() - interval '1 minute'),
  ('00000000-0000-4000-8940-000000000008', '00000000-0000-4000-8930-000000000003', 'gear',
    'T08 lapsed live', 'Harmonica set.', 120, '{}', 'live', null,
    now() - interval '4 days', now() - interval '3 days', now() + interval '57 days'),
  ('00000000-0000-4000-8940-000000000009', '00000000-0000-4000-8930-000000000001',
    'member_connect', 'T09 poster live to edit', 'Carpool to the auditions.', null, '{}', 'live',
    null, now() - interval '2 days', now() - interval '1 day', now() + interval '59 days'),
  ('00000000-0000-4000-8940-000000000010', '00000000-0000-4000-8930-000000000002',
    'musicians_wanted', 'T10 other pending to approve', 'Keys player wanted.', null, '{}',
    'pending', null, now(), null, null),
  ('00000000-0000-4000-8940-000000000011', '00000000-0000-4000-8930-000000000002', 'gear',
    'T11 other pending to reject', 'Posters.', null, '{}', 'pending', null, now(), null, null),
  ('00000000-0000-4000-8940-000000000013', '00000000-0000-4000-8930-000000000003',
    'member_connect', 'T13 lapsed connect live', 'Who is going to the jam?', null, '{}', 'live',
    null, now() - interval '4 days', now() - interval '3 days', now() + interval '57 days'),
  ('00000000-0000-4000-8940-000000000014', '00000000-0000-4000-8930-000000000002',
    'member_connect', 'T14 other connect live', 'Volunteers for the festival.', null,
    array[
      '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000008.jpg',
      '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000010.jpg',
      '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000011.jpg'
    ],
    'live', null, now() - interval '4 days', now() - interval '3 days',
    now() + interval '57 days');

-- The bucket, policies, privileges and constraints. Each policy is covered by the behaviour tests
-- below; a new one needs tests of its own.

select is(
  (select public from storage.buckets where id = 'listing-photos'),
  false,
  'the listing-photos bucket is private: no public URLs'
);

select results_eq(
  $$
    select file_size_limit, allowed_mime_types
    from storage.buckets
    where id = 'listing-photos'
  $$,
  $$ values (10485760::bigint, array['image/jpeg', 'image/png', 'image/webp']) $$,
  'listing photos are JPEG, PNG or WebP images of at most 10 MB'
);

select policies_are(
  'public', 'listings',
  array[
    'Visitors read live listings in the public categories',
    'Members read live listings and their own; moderators read all',
    'Active members submit listings',
    'Active posters change their listings; moderators change any',
    'Posters delete their own listings'
  ],
  'listings has only the policies tested here'
);

select results_eq(
  $$
    select policyname::text collate "default"
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (qual like '%listing-photos%' or with_check like '%listing-photos%')
    order by policyname
  $$,
  array[
    'Active members upload listing photos',
    'Anyone sees the photos of listings they can read',
    'Members remove their unused listing photos'
  ],
  'the listing-photos bucket has only the Storage policies tested here'
);

select table_privs_are(
  'public', 'listings', 'anon', array['SELECT'],
  'visitors can only read listings (live ones, as the policies allow)'
);

select table_privs_are(
  'public', 'listings', 'authenticated', array['SELECT', 'DELETE'],
  'members read and delete listings as the policies allow; inserts and updates are per column'
);

select results_eq(
  $$
    select string_agg(attname::text collate "default", ', ' order by attnum)
    from pg_attribute
    where attrelid = 'public.listings'::regclass
      and attnum > 0
      and not attisdropped
      and has_column_privilege('authenticated', attrelid, attnum, 'INSERT')
    union all
    select string_agg(attname::text collate "default", ', ' order by attnum)
    from pg_attribute
    where attrelid = 'public.listings'::regclass
      and attnum > 0
      and not attisdropped
      and has_column_privilege('authenticated', attrelid, attnum, 'UPDATE')
  $$,
  array[
    'category, title, body, price, photo_paths, contact_pref',
    'category, title, body, price, photo_paths, contact_pref, status, reject_reason'
  ],
  'members insert only what a poster writes, and update that plus the status and reject reason'
);

select throws_ok(
  $$
    insert into public.listings (profile_id, category, title, body)
    values ('00000000-0000-4000-8930-000000000001', 'gear', '   ', 'Body')
  $$,
  '23514', null,
  'a listing needs a title'
);

select throws_ok(
  $$
    insert into public.listings (profile_id, category, title, body, price)
    values ('00000000-0000-4000-8930-000000000001', 'gear', 'Amp', 'Body', -1)
  $$,
  '23514', null,
  'a price can''t be negative'
);

select throws_ok(
  $$
    insert into public.listings (profile_id, category, title, body)
    values ('00000000-0000-4000-8930-000000000001', 'lessons', 'Lessons', 'Body')
  $$,
  '22P02', null,
  'a listing is in one of the board''s categories'
);

select throws_ok(
  format(
    $$
      insert into public.listings (profile_id, category, title, body)
      values ('00000000-0000-4000-8930-000000000001', %L, 'Shirts', 'Body')
    $$,
    category
  ),
  '23514', null,
  'a listing can''t go in ' || category || ', which the board retired (decision 0041)'
)
from unnest(array['merch', 'street_team']) as category;

select throws_ok(
  $$
    insert into public.listings (profile_id, category, title, body, photo_paths)
    values ('00000000-0000-4000-8930-000000000001', 'gear', 'Amp', 'Body',
      array[
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000003.png',
        '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000006.jpg'
      ])
  $$,
  '23514', null,
  'a listing''s photos are in its poster''s own folder, so it can''t publish another member''s upload'
);

select throws_ok(
  $$
    insert into public.listings (profile_id, category, title, body, status)
    values ('00000000-0000-4000-8930-000000000001', 'gear', 'Amp', 'Body', 'live')
  $$,
  '23514', null,
  'a live listing has its approval date and its expiry'
);

-- A visitor

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live', 'T08 lapsed live'],
  'a visitor reads only live listings, none past its expiry and none in Member Connect'
);

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
    order by name
  $$,
  array[
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'
  ],
  'a visitor sees every photo of live listings and no others, and none in Member Connect'
);

select throws_ok(
  $$ insert into public.listings (category, title, body) values ('gear', 'Amp', 'Body') $$,
  '42501', null,
  'a visitor can''t submit a listing'
);

select throws_ok(
  $$ update public.listings set title = 'Changed' $$,
  '42501', null,
  'a visitor can''t change a listing'
);

select throws_ok(
  $$ delete from public.listings $$,
  '42501', null,
  'a visitor can''t delete a listing'
);

select throws_ok(
  $$
    insert into storage.objects (bucket_id, name)
    values ('listing-photos',
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000009.jpg')
  $$,
  '42501', null,
  'a visitor can''t upload a photo'
);

select throws_ok(
  $$ select private.has_active_membership() $$,
  '42501', null,
  'a visitor can''t call the membership check'
);

reset role;

-- Another active member (Band): reads the poster's live listings, changes none of them

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000002", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array[
    'T01 poster live', 'T03 other live', 'T04 other pending', 'T05 other rejected',
    'T06 other expired', 'T07 other live past expiry', 'T08 lapsed live',
    'T09 poster live to edit', 'T10 other pending to approve', 'T11 other pending to reject',
    'T13 lapsed connect live', 'T14 other connect live'
  ],
  'a member reads live listings and all of their own, not other members'' pending ones'
);

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
    order by name
  $$,
  array[
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000004.webp',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000006.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000008.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000010.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000011.jpg'
  ],
  'a member sees the photos of live listings and their own uploads, not other members'' others'
);

select is_empty(
  $$
    update public.listings set body = 'Changed'
    where id = '00000000-0000-4000-8940-000000000001'
    returning id
  $$,
  'a member can''t change another member''s listing'
);

select is_empty(
  $$ delete from public.listings where id = '00000000-0000-4000-8940-000000000001' returning id $$,
  'a member can''t delete another member''s listing'
);

select throws_ok(
  $$
    insert into storage.objects (bucket_id, name)
    values ('listing-photos',
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000009.jpg')
  $$,
  '42501', null,
  'a member can''t upload into another member''s folder'
);

reset role;

-- Staff who don't moderate: an editor and a membership manager, who have no membership, read what
-- any visitor reads

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000008", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live', 'T08 lapsed live'],
  'an editor without a membership reads only live listings, and none in Member Connect'
);

select is_empty(
  $$
    update public.listings set status = 'rejected'
    where id = '00000000-0000-4000-8940-000000000003'
    returning id
  $$,
  'an editor can''t change a listing''s status'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000009", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live', 'T08 lapsed live'],
  'nor does a membership manager without a membership'
);

reset role;

-- The poster, an active Individual member: submits, uploads, edits and deletes their own

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000001", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array[
    'T01 poster live', 'T02 poster pending', 'T03 other live', 'T08 lapsed live',
    'T09 poster live to edit', 'T13 lapsed connect live', 'T14 other connect live'
  ],
  'the poster reads live listings and all of their own'
);

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
    order by name
  $$,
  array[
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000002.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000003.png',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000008.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000010.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000011.jpg'
  ],
  'the poster sees their own photos, a pending listing''s and an unused upload included, and all '
    || 'three of another member''s in Member Connect'
);

select lives_ok(
  $$
    insert into storage.objects (bucket_id, name, version, metadata)
    values
      ('listing-photos',
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000005.jpg', 'v5',
        '{"size": 6000000}'),
      ('listing-photos',
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000012.jpg', 'v12',
        '{"size": 4000000}'),
      ('listing-photos',
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000013.jpg', 'v13',
        '{"size": 485760}'),
      ('listing-photos',
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000014.jpg', 'v14',
        '{"size": 485761}')
  $$,
  'an active member uploads photos into their own folder'
);

select throws_ok(
  format(
    $$ insert into public.listings (category, title, body, photo_paths) values ('gear', 'Amp', 'Body', %L) $$,
    array(
      select '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-0000000000' || photo
      from unnest(photos) with ordinality as chosen (photo, place)
      order by place
    )
  ),
  '23514', null,
  why
)
from (
  values
    (array['03.png', '12.jpg', '13.jpg', '14.jpg'], 'a listing can''t have four photos'),
    (array['13.jpg', '13.jpg'], 'a listing can''t have the same photo twice'),
    (array['05.jpg', '12.jpg', '14.jpg'], 'a listing''s photos can''t be over 10 MB together')
) as refused (photos, why);

select throws_ok(
  $$
    insert into public.listings (category, title, body, photo_paths)
    values ('gear', 'Amp', 'Body',
      array[array['00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000013.jpg']])
  $$,
  '23514', null,
  'a listing''s photos are one plain list'
);

select throws_ok(
  $$ insert into public.listings (category, title, body, photo_paths) values ('gear', 'Amp', 'Body', null) $$,
  '23502', null,
  'a listing without photos has an empty list, which the pages count on'
);

select lives_ok(
  $$
    insert into public.listings (category, title, body, price, photo_paths, contact_pref)
    values ('gear', 'T12 poster new', 'Harmonica set with case.', 120,
      array[
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000012.jpg',
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000005.jpg',
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000013.jpg'
      ],
      'phone')
  $$,
  'an active member submits a listing with three photos, 10 MB together'
);

select results_eq(
  $$
    select status::text, profile_id::text, approved_at is null and expires_at is null
    from public.listings
    where title = 'T12 poster new'
  $$,
  $$ values ('pending', '00000000-0000-4000-8930-000000000001', true) $$,
  'a new listing is the poster''s own and waits for a moderator'
);

select is(
  (select photo_versions from public.listings where title = 'T12 poster new'),
  array['v12', 'v5', 'v13'],
  'a new listing keeps the version of each photo it was submitted with, in the poster''s order'
);

select throws_ok(
  $$
    insert into public.listings (category, title, body, photo_paths)
    values ('gear', 'Amp', 'Body',
      array[
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000003.png',
        '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000099.jpg'
      ])
  $$,
  '23503', null,
  'a listing can''t show a photo that isn''t in Storage yet, so no photo arrives after review'
);

select throws_ok(
  $$
    update public.listings
    set photo_paths = array[
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000099.jpg'
    ]
    where id = '00000000-0000-4000-8940-000000000009'
  $$,
  '23503', null,
  'the poster can''t change a listing''s photos to one that isn''t in Storage yet'
);

select throws_ok(
  $$
    update public.listings
    set photo_paths = array[
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000003.png',
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000005.jpg'
    ]
    where id = '00000000-0000-4000-8940-000000000009'
  $$,
  '23505', null,
  'two listings can''t show the same photo, so deleting one leaves the other''s photos alone'
);

select throws_ok(
  $$
    insert into public.listings (category, title, body, status)
    values ('gear', 'Amp', 'Body', 'live')
  $$,
  '42501', null,
  'a member can''t submit a listing as already live'
);

select throws_ok(
  $$
    insert into public.listings (profile_id, category, title, body)
    values ('00000000-0000-4000-8930-000000000002', 'gear', 'Amp', 'Body')
  $$,
  '42501', null,
  'a member can''t submit a listing in another member''s name'
);

select throws_ok(
  $$
    insert into public.listings (category, title, body, photo_paths)
    values ('gear', 'Amp', 'Body',
      array['00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000006.jpg'])
  $$,
  '23503', null,
  'a member can''t put another member''s upload on their listing: they can''t even find it'
);

select lives_ok(
  $$
    update public.listings set body = 'Carpool to the auditions. Two seats left.'
    where id = '00000000-0000-4000-8940-000000000009'
  $$,
  'the poster changes their own live listing'
);

select results_eq(
  $$
    select status::text, approved_at is null and expires_at is null
    from public.listings
    where id = '00000000-0000-4000-8940-000000000009'
  $$,
  $$ values ('pending', true) $$,
  'a changed listing goes back to the moderators, so the change isn''t public unreviewed'
);

select throws_ok(
  $$
    update public.listings set status = 'live'
    where id = '00000000-0000-4000-8940-000000000002'
  $$,
  '42501', null,
  'the poster can''t approve their own listing'
);

select is_empty(
  $$
    update public.listings set body = 'Changed'
    where id = '00000000-0000-4000-8940-000000000003'
    returning id
  $$,
  'the poster can''t change another member''s listing'
);

select is_empty(
  $$ delete from public.listings where id = '00000000-0000-4000-8940-000000000003' returning id $$,
  'the poster can''t delete another member''s listing'
);

select throws_ok(
  $$
    insert into storage.objects (bucket_id, name)
    values ('listing-photos',
      '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000009.jpg')
  $$,
  '42501', null,
  'the poster can''t upload into another member''s folder'
);

select throws_ok(
  $$
    insert into storage.objects (bucket_id, name)
    values ('listing-photos', '00000000-0000-4000-8930-000000000001/photo.gif')
  $$,
  '42501', null,
  'an upload is named like a listing photo: a random id and .jpg, .png or .webp'
);

set local storage.allow_delete_query = 'true';

select is_empty(
  $$
    delete from storage.objects
    where name in (
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'
    )
    returning name
  $$,
  'the poster can''t remove either photo a listing still shows'
);

select results_eq(
  $$
    delete from storage.objects
    where name = '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000003.png'
    returning name
  $$,
  array['00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000003.png'],
  'the poster removes an upload no listing shows'
);

select results_eq(
  $$ delete from public.listings where id = '00000000-0000-4000-8940-000000000002' returning title $$,
  array['T02 poster pending'],
  'the poster deletes their own listing'
);

select results_eq(
  $$
    delete from storage.objects
    where name = '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000002.jpg'
    returning name
  $$,
  array['00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000002.jpg'],
  'then the deleted listing''s photo can be removed'
);

reset role;

-- Members without an active membership can't submit, upload or change listings, and in Member
-- Connect they read only a listing of their own

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000003", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live', 'T08 lapsed live', 'T13 lapsed connect live'],
  'a member whose membership ended reads the public categories and their own listings'
);

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
    order by name
  $$,
  array[
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'
  ],
  'a member whose membership ended sees no photo in Member Connect'
);

select throws_ok(
  $$ insert into public.listings (category, title, body) values ('gear', 'Amp', 'Body') $$,
  '42501', null,
  'a member whose membership ended yesterday can''t submit a listing'
);

select throws_ok(
  $$
    insert into storage.objects (bucket_id, name)
    values ('listing-photos',
      '00000000-0000-4000-8930-000000000003/00000000-0000-4000-8950-000000000009.jpg')
  $$,
  '42501', null,
  'a member whose membership ended can''t upload a photo'
);

select is_empty(
  $$
    update public.listings set body = 'Changed'
    where id = '00000000-0000-4000-8940-000000000008'
    returning id
  $$,
  'a member whose membership ended can''t change their listing'
);

select results_eq(
  $$ delete from public.listings where id = '00000000-0000-4000-8940-000000000008' returning title $$,
  array['T08 lapsed live'],
  'a member whose membership ended can still delete their listing'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000004", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live'],
  'Member Connect ends at expires_at too: a membership ending this instant doesn''t read it'
);

select throws_ok(
  $$ insert into public.listings (category, title, body) values ('gear', 'Amp', 'Body') $$,
  '42501', null,
  'posting ends at expires_at: a membership ending this instant can''t submit a listing'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000005", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live'],
  'someone who signed up but never paid reads only the public categories'
);

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
    order by name
  $$,
  array[
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'
  ],
  'someone who never paid sees no photo in Member Connect'
);

select throws_ok(
  $$ insert into public.listings (category, title, body) values ('gear', 'Amp', 'Body') $$,
  '42501', null,
  'someone who signed up but never paid can''t submit a listing'
);

reset role;

-- Nor does an end date without a level: a membership is active only with both

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000010", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live'],
  'someone with an end date but no level reads only the public categories'
);

select throws_ok(
  $$ insert into public.listings (category, title, body) values ('gear', 'Amp', 'Body') $$,
  '42501', null,
  'someone with an end date but no level can''t submit a listing'
);

reset role;

-- A moderator (no membership needed: the role is enough)

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000006", "role": "authenticated"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array[
    'T01 poster live', 'T03 other live', 'T04 other pending', 'T05 other rejected',
    'T06 other expired', 'T07 other live past expiry', 'T09 poster live to edit',
    'T10 other pending to approve', 'T11 other pending to reject', 'T12 poster new',
    'T13 lapsed connect live', 'T14 other connect live'
  ],
  'a moderator reads every listing'
);

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
    order by name
  $$,
  array[
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000005.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000012.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000013.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000004.webp',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000008.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000010.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000011.jpg'
  ],
  'a moderator sees every photo of every listing, but not uploads no listing shows'
);

select lives_ok(
  $$
    update public.listings set status = 'live'
    where id = '00000000-0000-4000-8940-000000000010'
  $$,
  'a moderator approves a listing'
);

select results_eq(
  $$
    select
      status::text,
      approved_at = now(),
      expires_at = now() + interval '60 days',
      reject_reason is null
    from public.listings
    where id = '00000000-0000-4000-8940-000000000010'
  $$,
  $$ values ('live', true, true, true) $$,
  'approving a listing starts its 60 days'
);

select lives_ok(
  $$
    update public.listings set status = 'rejected', reject_reason = 'Please add the price.'
    where id = '00000000-0000-4000-8940-000000000011'
  $$,
  'a moderator rejects a listing with a reason'
);

select results_eq(
  $$
    select status::text, reject_reason
    from public.listings
    where id = '00000000-0000-4000-8940-000000000011'
  $$,
  $$ values ('rejected', 'Please add the price.') $$,
  'the rejected listing keeps the reason for the poster'
);

select throws_ok(
  $$
    update public.listings set title = 'Edited by the moderator'
    where id = '00000000-0000-4000-8940-000000000003'
  $$,
  '42501', null,
  'a moderator can''t change what a poster wrote'
);

select throws_ok(
  $$
    update public.listings set expires_at = now() + interval '1 year'
    where id = '00000000-0000-4000-8940-000000000003'
  $$,
  '42501', null,
  'a moderator can''t set a listing''s expiry: approving sets it'
);

select is_empty(
  $$ delete from public.listings where id = '00000000-0000-4000-8940-000000000003' returning id $$,
  'a moderator can''t delete a member''s listing'
);

reset role;

-- After the moderator's decisions: the approved listing is public at once, the rejected one isn't

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select results_eq(
  $$
    select title from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
    order by title
  $$,
  array['T01 poster live', 'T03 other live', 'T10 other pending to approve'],
  'a visitor now reads the approved listing, not the rejected one or the one changed since approval'
);

reset role;

-- A photo replaced in Storage after review (an upload link made with x-upsert overwrites the object
-- past the policies) stops showing: the listing kept the version the moderator saw. Each photo has
-- its own: v7 is the version of the listing's other photo, which doesn't make this one right.

update storage.objects set version = 'v7'
where name = '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg';

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
  $$,
  array['00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'],
  'a visitor no longer sees a live listing''s photo once it''s replaced in Storage, only its other one'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000006", "role": "authenticated"}';

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
    order by name
  $$,
  array[
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000005.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000012.jpg',
    '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000013.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000004.webp',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000008.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000010.jpg',
    '00000000-0000-4000-8930-000000000002/00000000-0000-4000-8950-000000000011.jpg'
  ],
  'nor does a moderator'
);

reset role;

-- Saving the listing again with the same photos doesn't take the replaced version: only a changed
-- list is looked up again, and changing it sends the listing back to the moderators
-- (listing_moderation_test.sql).

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000001", "role": "authenticated"}';

select results_eq(
  $$
    update public.listings
    set photo_paths = array[
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000001.jpg',
      '00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'
    ]
    where id = '00000000-0000-4000-8940-000000000001'
    returning status::text, photo_versions
  $$,
  $$ values ('live', array['v1', 'v7']) $$,
  'the poster saves their live listing again with the same photos: it keeps the reviewed versions'
);

reset role;

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select results_eq(
  $$
    select name from storage.objects
    where bucket_id = 'listing-photos' and name like '00000000-0000-4000-8930-%'
  $$,
  array['00000000-0000-4000-8930-000000000001/00000000-0000-4000-8950-000000000007.jpg'],
  'so a visitor still doesn''t see the photo replaced after review'
);

reset role;

-- An administrator moderates too

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000007", "role": "authenticated"}';

select is(
  (
    select count(*)::int from public.listings
    where profile_id::text like '00000000-0000-4000-8930-%'
  ),
  12,
  'an administrator reads every listing'
);

select lives_ok(
  $$
    update public.listings set status = 'rejected', reject_reason = 'Sold out, says the poster.'
    where id = '00000000-0000-4000-8940-000000000003'
  $$,
  'an administrator takes a live listing down'
);

select is(
  (select status::text from public.listings where id = '00000000-0000-4000-8940-000000000003'),
  'rejected',
  'the listing taken down is rejected'
);

reset role;

-- Server code with the service role: the scheduled job marks listings expired

set local role service_role;
set local request.jwt.claims to '{"role": "service_role"}';

select lives_ok(
  $$
    update public.listings set status = 'expired'
    where id = '00000000-0000-4000-8940-000000000001'
  $$,
  'the service role changes a listing''s status (the scheduled expiry job)'
);

select is(
  (select status::text from public.listings where id = '00000000-0000-4000-8940-000000000001'),
  'expired',
  'the listing is expired'
);

reset role;

select * from finish();
rollback;
