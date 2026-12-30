-- Deleting classifieds listings 30 days after they come down (decision 0029):
-- delete_expired_listings() and listing_photo_deletions, in
-- supabase/migrations/20261221213500_delete_expired_listings.sql.
--
-- The function takes the time to work from as a parameter. As in listing_expiry_test.sql, these
-- tests pass a fake clock in June 2001, long before any fixture listing was posted, so it deletes
-- only the test listings below. 2001-06-15 13:00 UTC is 8 AM on June 15 in the Ozarks (Central
-- Daylight Time, UTC-5), and 30 days before June 15 is May 16. The job runs as the service role, so
-- the tests do too. Deleting the photos themselves is the job's part (lib/jobs/listing-store.ts,
-- tested against Storage in e2e/daily-jobs.spec.ts).
--
-- The test user is created here, inside the transaction. Its id starts 00000000-0000-4000-8a40-,
-- the listings' 00000000-0000-4000-8a50- and the photos' 00000000-0000-4000-8a60-; the last two
-- digits name a listing below, and its photo has the same ones. The first listing has two more, 11
-- and 12.
begin;
select plan(21);

insert into auth.users (id, email)
values ('00000000-0000-4000-8a40-000000000001', 'test.poster@example.com');

-- Where a listing's photo is: in its poster's folder.
create function pg_temp.photo(n text)
returns text
language sql
immutable
as $$
  select '00000000-0000-4000-8a40-000000000001/00000000-0000-4000-8a60-0000000000' || n || '.jpg';
$$;

insert into storage.objects (bucket_id, name, version)
select 'listing-photos', pg_temp.photo(n), 'v' || n
from unnest(array['01', '03', '04', '05', '09', '11', '12']) as n;

-- Listings, as K-1, K-2 and K-4 leave them: approving sets expires_at 60 days later, and the daily
-- job marks a listing expired once that has passed.
insert into public.listings (
  id, profile_id, category, title, body, photo_paths, status, reject_reason, approved_at, expires_at
)
select
  ('00000000-0000-4000-8a50-0000000000' || l.n)::uuid, '00000000-0000-4000-8a40-000000000001',
  'gear', l.title, 'Details.', l.photos, l.status::public.listing_status, l.reject_reason,
  l.expires_at - interval '60 days', l.expires_at
from (
  values
    -- May 16, noon: 30 days before June 15.
    ('01', 'Came down 30 days ago', 'expired', null,
      array[pg_temp.photo('01'), pg_temp.photo('11'), pg_temp.photo('12')],
      '2001-05-16 17:00+00'::timestamptz),
    -- May 16, 11:30 PM: still 30 days in the Ozarks, though it's May 17 in UTC.
    ('02', 'Came down 30 days ago, late', 'expired', null, '{}', '2001-05-17 04:30+00'),
    -- May 17, 12:30 AM: 29 days.
    ('03', 'Came down 29 days ago', 'expired', null, array[pg_temp.photo('03')],
      '2001-05-17 05:30+00'),
    -- Long ago: the runs since were missed.
    ('04', 'Came down in January', 'expired', null, array[pg_temp.photo('04')],
      '2001-01-10 18:00+00'),
    -- Taken down by a moderator, so rejected: the dates stay.
    ('05', 'Taken down in January', 'rejected', 'Sold elsewhere.', array[pg_temp.photo('05')],
      '2001-01-10 18:00+00'),
    -- Never approved, so no dates.
    ('06', 'Pending', 'pending', null, '{}', null),
    -- Still on the classifieds.
    ('07', 'Live', 'live', null, '{}', '2001-06-20 17:00+00'),
    -- Its 60 days ended in January, but no run has marked it expired.
    ('08', 'Live past its end', 'live', null, '{}', '2001-01-10 18:00+00')
) as l (n, title, status, reject_reason, photos, expires_at);

-- What hangs on a listing: the reminder sent before it came down, and a message to its poster.
insert into public.listing_reminders (listing_id, expires_at)
values
  ('00000000-0000-4000-8a50-000000000001', '2001-05-16 17:00+00'),
  ('00000000-0000-4000-8a50-000000000003', '2001-05-17 05:30+00');
insert into public.listing_messages (listing_id, sender_email_hash, sender_ip_hash)
values
  ('00000000-0000-4000-8a50-000000000001', repeat('a', 64), repeat('b', 64)),
  ('00000000-0000-4000-8a50-000000000003', repeat('a', 64), repeat('b', 64));

-- Who can reach the table and the function.

select policies_are(
  'public', 'listing_photo_deletions', array[]::name[],
  'listing_photo_deletions has no policies: only the service role, which bypasses row level '
    || 'security, reads and writes it'
);

select table_privs_are(
  'public', 'listing_photo_deletions', 'anon', array[]::text[],
  'visitors have no privileges on listing_photo_deletions'
);

select table_privs_are(
  'public', 'listing_photo_deletions', 'authenticated', array[]::text[],
  'members have no privileges on listing_photo_deletions'
);

select function_privs_are(
  'public', 'delete_expired_listings', array['timestamp with time zone'], 'anon', array[]::text[],
  'visitors can''t call delete_expired_listings'
);

select function_privs_are(
  'public', 'delete_expired_listings', array['timestamp with time zone'], 'authenticated',
  array[]::text[],
  'members can''t call delete_expired_listings'
);

select function_privs_are(
  'public', 'delete_expired_listings', array['timestamp with time zone'], 'service_role',
  array['EXECUTE'],
  'the service role can call delete_expired_listings'
);

set local role service_role;

-- A photo noted on an earlier day that Storage couldn't delete then.
insert into public.listing_photo_deletions (photo_path, listing_deleted_at)
values (pg_temp.photo('09'), '2001-06-14 13:00+00');

select is(
  public.delete_expired_listings('2001-06-15 13:00:00+00'),
  3,
  'the service role deletes the three listings that came down 30 days ago or more, and counts them'
);

select bag_eq(
  $$
    select right(id::text, 2), title
    from public.listings
    where id::text like '00000000-0000-4000-8a50-%'
  $$,
  $$
    values
      ('03', 'Came down 29 days ago'), ('05', 'Taken down in January'), ('06', 'Pending'),
      ('07', 'Live'), ('08', 'Live past its end')
  $$,
  'days count on the Society''s calendar, so 11:30 PM on May 16 is 30 days ago and 12:30 AM on May '
    || '17 is 29; only expired listings go, never a rejected, pending or live one, however old'
);

select results_eq(
  $$
    select photo_path, listing_deleted_at
    from public.listing_photo_deletions
    where photo_path like '00000000-0000-4000-8a40-%'
    order by photo_path
  $$,
  $$
    values
      (pg_temp.photo('01'), now()), (pg_temp.photo('04'), now()),
      (pg_temp.photo('09'), '2001-06-14 13:00+00'::timestamptz),
      (pg_temp.photo('11'), now()), (pg_temp.photo('12'), now())
  $$,
  'the deleted listings'' photos are noted for the job, all three of one listing''s, beside one left '
    || 'from before; nothing for a listing without a photo or one that stays'
);

select is_empty(
  $$
    select listing_id from public.listing_reminders
    where listing_id = '00000000-0000-4000-8a50-000000000001'
    union all
    select listing_id from public.listing_messages
    where listing_id = '00000000-0000-4000-8a50-000000000001'
  $$,
  'a deleted listing''s reminders and the records of the messages to its poster go with it'
);

select results_eq(
  $$
    select
      (
        select count(*)::integer from public.listing_reminders
        where listing_id = '00000000-0000-4000-8a50-000000000003'
      ),
      (
        select count(*)::integer from public.listing_messages
        where listing_id = '00000000-0000-4000-8a50-000000000003'
      )
  $$,
  $$ values (1, 1) $$,
  'a listing that stays keeps its own'
);

select is(
  public.delete_expired_listings('2001-06-15 13:00:00+00'),
  0,
  'running it again the same day deletes nothing more'
);

select is(
  public.delete_expired_listings('2001-06-16 04:59:59+00'),
  0,
  'at 11:59 PM it is still June 15 in the Ozarks (June 16 in UTC): 29 days are still 29'
);

-- The listing's photo is noted already: its poster put the photo in a new listing through the API
-- before the job had deleted it.
insert into public.listing_photo_deletions (photo_path) values (pg_temp.photo('03'));

select is(
  public.delete_expired_listings('2001-06-16 05:00:00+00'),
  1,
  'at midnight in the Ozarks the count moves on a day: 29 days become 30, and a photo that is '
    || 'noted already doesn''t stop the deletion'
);

select is(
  public.expire_listings('2001-06-16 13:00:00+00'),
  1,
  'a listing whose end every run missed is marked expired by the next one'
);

select is(
  public.delete_expired_listings('2001-06-16 13:00:00+00'),
  1,
  'and deleted by the same run'
);

reset role;

-- Members and visitors can't read the photos noted, or delete listings by the function.

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a40-000000000001", "role": "authenticated"}';

select throws_ok(
  $$ select * from public.listing_photo_deletions $$,
  '42501', null,
  'a member can''t read listing_photo_deletions, not even for their own photos'
);

select throws_ok(
  $$ insert into public.listing_photo_deletions (photo_path) values ('someone/else.jpg') $$,
  '42501', null,
  'a member can''t note a photo, which would have the job delete it'
);

select throws_ok(
  $$ select public.delete_expired_listings('2001-07-15 13:00:00+00') $$,
  '42501', null,
  'a member can''t delete expired listings'
);

reset role;
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select throws_ok(
  $$ select * from public.listing_photo_deletions $$,
  '42501', null,
  'a visitor can''t read listing_photo_deletions'
);

select throws_ok(
  $$ select public.delete_expired_listings('2001-07-15 13:00:00+00') $$,
  '42501', null,
  'a visitor can''t delete expired listings'
);

reset role;

select * from finish();
rollback;
