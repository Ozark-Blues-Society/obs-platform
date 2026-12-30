-- Deleting a former member's account and payment records 5 years after their membership ends
-- (decision 0033): former_members_to_delete(), delete_former_member() and private.delete_account(),
-- in supabase/migrations/20261221233000_delete_former_members.sql, and gig_sender_removals, where
-- the deletion notes the account so the job takes their name off the gigs they sent (decision 0034,
-- 20261222020000_five_year_deletion_details.sql).
--
-- The functions take the time to work from as a parameter. As in listing_deletion_test.sql, these
-- tests pass a fake clock in June 2001, so only the test members below can be due: 2001-06-15 13:00
-- UTC is 8 AM on June 15 in the Ozarks (Central Daylight Time, UTC-5), and 5 years before is June
-- 15, 1996. The job runs as the service role, so the tests do too, except to look at Auth's tables,
-- which it can't read. former_member_deletion_race_test.sql tests a payment that arrives during a
-- deletion.
--
-- The test users are created here, inside the transaction. Their ids start 00000000-0000-4000-8a70-,
-- the payments' 00000000-0000-4000-8a80- and the photos' 00000000-0000-4000-8a90-; the last two
-- digits name a member below.
begin;
select plan(41);

create function pg_temp.member(n text)
returns uuid
language sql
immutable
as $$ select ('00000000-0000-4000-8a70-0000000000' || n)::uuid; $$;

create function pg_temp.payment(n text)
returns uuid
language sql
immutable
as $$ select ('00000000-0000-4000-8a80-0000000000' || n)::uuid; $$;

-- Where a member's photo is: in their folder.
create function pg_temp.photo(n text, photo text)
returns text
language sql
immutable
as $$
  select pg_temp.member(n)::text || '/00000000-0000-4000-8a90-0000000000' || photo || '.jpg';
$$;

create temporary table test_members (n text primary key, about text, expires_at timestamptz);
grant select on test_members to service_role;
insert into test_members (n, about, expires_at)
values
  -- June 14, noon: 5 years were over yesterday.
  ('01', 'Ended 5 years and a day ago', '1996-06-14 17:00+00'),
  -- June 14, 11:59 PM, as the ClubExpress import records a last day. June 15 already in UTC.
  ('02', 'Ended 5 years and a day ago, late', '1996-06-15 04:59:59.999+00'),
  -- June 15, 12 AM: today is the last day of the 5 years.
  ('03', 'Ended 5 years ago today', '1996-06-15 05:00+00'),
  ('04', 'Ended in January 1996, with a flag staff have closed', '1996-01-10 18:00+00'),
  ('05', 'Current', '2001-12-01 18:00+00'),
  ('06', 'Left in 1994, rejoined, lapsed again', '2000-08-01 17:00+00'),
  ('07', 'Never had a membership', null),
  ('08', 'Moderator', '1995-01-10 18:00+00'),
  ('09', 'Unmatched payment on the review list', '1995-01-10 18:00+00'),
  ('10', 'Refund on the review list', '1995-01-10 18:00+00'),
  -- pg_temp.goes_on() gives this one an end date, and takes it back.
  ('12', 'For trying other dates', null);
-- By the database's own clock, not the tests': the 5 years have 4 to go.
insert into test_members (n, about, expires_at)
values ('11', 'Ended a year ago', now() - interval '1 year');

-- The sign-up trigger makes the profiles.
insert into auth.users (id, email)
select pg_temp.member(n), 'test.former' || n || '@example.com' from test_members;
update public.profiles as p
set level = 'individual', expires_at = m.expires_at
from test_members as m
where p.id = pg_temp.member(m.n) and m.expires_at is not null;

insert into public.user_roles (profile_id, role) values (pg_temp.member('08'), 'moderator');

-- Payments, with the buyer's details as Zeffy gives them.
insert into public.payments (
  id, profile_id, kind, amount_cents, paid_at, level, period_end, zeffy_payment_id, zeffy_details,
  review_reason, flagged_at, reviewed_at, review_outcome, recorded_by
)
select
  pg_temp.payment(p.n), pg_temp.member(p.member), p.kind::public.payment_kind, 3000, p.paid_at,
  'individual', p.period_end, p.zeffy_id,
  case when p.kind = 'zeffy' then '{"buyer": {"email": "test.buyer@example.com"}}'::jsonb end,
  p.reason::public.payment_review_reason, case when p.reason is not null then p.paid_at end,
  p.reviewed_at, case when p.reviewed_at is not null then 'dismissed'::public.payment_review_outcome end,
  pg_temp.member(p.recorded_by)
from (
  values
    ('01', '01', 'zeffy', '1995-06-14 17:00+00'::timestamptz, '1996-06-14 17:00+00'::timestamptz,
      'test-former-01', null, null::timestamptz, null),
    ('02', '01', 'check', '1994-06-14 17:00+00', '1995-06-14 17:00+00', null, null, null, null),
    -- Flagged, then closed by staff.
    ('03', '04', 'zeffy', '1996-02-20 18:00+00', null, 'test-former-03', 'unmatched',
      '1996-02-25 18:00+00', null),
    -- A current member's, recorded by the first member while they were staff.
    ('05', '05', 'cash', '2000-12-01 18:00+00', '2001-12-01 18:00+00', null, null, null, '01'),
    -- From before they left and rejoined.
    ('06', '06', 'check', '1993-08-01 17:00+00', '1994-08-01 17:00+00', null, null, null, null),
    -- Still on the review list.
    ('09', '09', 'zeffy', '2001-06-14 17:00+00', null, 'test-former-09', 'unmatched', null, null),
    ('10', '10', 'zeffy', '1994-01-10 18:00+00', '1995-01-10 18:00+00', 'test-former-10',
      'refunded', null, null)
) as p (n, member, kind, paid_at, period_end, zeffy_id, reason, reviewed_at, recorded_by);

-- The rest of what the first member has: one row wherever the database keeps something of theirs.
insert into public.membership_emails (profile_id, kind, expires_at)
values (pg_temp.member('01'), 'membership_lapsed', '1996-06-14 17:00+00');
insert into public.email_address_changes (profile_id, old_email, new_email)
values (pg_temp.member('01'), 'test.old@example.com', 'test.former01@example.com');
insert into public.gig_submissions (profile_id) values (pg_temp.member('01'));
insert into public.venue_directors (profile_id, venue_id, created_by)
values (pg_temp.member('01'), 'test-former-venue', pg_temp.member('01'));
insert into auth.identities (provider_id, user_id, identity_data, provider)
values (pg_temp.member('01')::text, pg_temp.member('01'), '{"email": "test.former01@example.com"}',
  'email');
insert into auth.sessions (id, user_id) values (pg_temp.member('01'), pg_temp.member('01'));
insert into public.mailerlite_subscribers (profile_id, subscriber_id, email)
values (pg_temp.member('01'), 'test-former-01', 'test.former01@example.com');

-- What Auth logged: the first member's own sign-in, a change staff made to their account, and
-- another member's sign-in.
insert into auth.audit_log_entries (id, payload, created_at)
values
  (pg_temp.member('01'), json_build_object('action', 'login', 'actor_id', pg_temp.member('01'),
    'actor_username', 'test.former01@example.com'), '1996-01-10 18:00+00'),
  (pg_temp.member('02'), json_build_object('action', 'user_modified',
    'actor_id', '00000000-0000-0000-0000-000000000000', 'actor_username', 'service_role',
    'traits', json_build_object('user_id', pg_temp.member('01'),
      'user_email', 'test.former01@example.com')), '1996-01-10 18:00+00'),
  (pg_temp.member('05'), json_build_object('action', 'login', 'actor_id', pg_temp.member('05'),
    'actor_username', 'test.former05@example.com'), '2001-01-10 18:00+00');

-- Photos: a listing's, one no listing shows (its listing was never saved), their artist listing's,
-- and other members'.
insert into storage.objects (bucket_id, name, version)
values
  ('listing-photos', pg_temp.photo('01', '01'), 'v1'),
  ('listing-photos', pg_temp.photo('01', '02'), 'v1'),
  ('listing-photos', pg_temp.photo('01', '06'), 'v1'),
  ('listing-photos', pg_temp.photo('02', '03'), 'v1'),
  ('listing-photos', pg_temp.photo('05', '04'), 'v1'),
  -- A file for members, in the other bucket, under a name that starts the same way.
  ('member-files', pg_temp.photo('01', '05'), 'v1');
-- Taken down by a moderator: only its poster would have deleted it.
insert into public.listings (profile_id, category, title, body, photo_paths, status, reject_reason)
values (pg_temp.member('01'), 'gear', 'Test listing', 'Details.', array[pg_temp.photo('01', '01')],
  'rejected', 'Not music gear.');
insert into public.artist_listings (profile_id, act_name, photo_path, website)
values (pg_temp.member('01'), 'Test act', pg_temp.photo('01', '06'), 'https://act.example.com');

-- The first day a member is due whose last day, as the ClubExpress import records it, was p_last_day.
create function pg_temp.goes_on(p_last_day date)
returns date
language plpgsql
as $$
declare
  day date := p_last_day + 1820;
begin
  update public.profiles
  set expires_at = (p_last_day + time '23:59:59.999') at time zone 'America/Chicago'
  where id = pg_temp.member('12');
  while not exists (
    select
    from public.former_members_to_delete(day::timestamp at time zone 'America/Chicago') as due (id)
    where due.id = pg_temp.member('12')
  ) loop
    day := day + 1;
  end loop;
  update public.profiles set expires_at = null where id = pg_temp.member('12');
  return day;
end;
$$;

-- Who can reach the notes and call the functions.

select policies_are(
  'public', 'gig_sender_removals', array[]::name[],
  'gig_sender_removals has no policies: only the service role, which bypasses row level security, '
    || 'reads and writes it'
);

select table_privs_are(
  'public', 'gig_sender_removals', 'anon', array[]::text[],
  'visitors have no privileges on gig_sender_removals'
);

select table_privs_are(
  'public', 'gig_sender_removals', 'authenticated', array[]::text[],
  'members have no privileges on gig_sender_removals'
);

select function_privs_are(
  'public', 'former_members_to_delete', array['timestamp with time zone'], role::name,
  case role when 'service_role' then array['EXECUTE'] else array[]::text[] end,
  'former_members_to_delete is for the service role only: ' || role
)
from unnest(array['anon', 'authenticated', 'service_role']) as role;

select function_privs_are(
  'public', 'delete_former_member', array['uuid', 'timestamp with time zone'], role::name,
  case role when 'service_role' then array['EXECUTE'] else array[]::text[] end,
  'delete_former_member is for the service role only: ' || role
)
from unnest(array['anon', 'authenticated', 'service_role']) as role;

select function_privs_are(
  'private', 'delete_account', array['uuid'], role::name,
  case role when 'service_role' then array['EXECUTE'] else array[]::text[] end,
  'private.delete_account is for the service role only: ' || role
)
from unnest(array['anon', 'authenticated', 'service_role']) as role;

set local role service_role;

-- Who is due.

select results_eq(
  $$ select * from public.former_members_to_delete('2001-06-15 13:00:00+00') $$,
  $$ values (pg_temp.member('04')), (pg_temp.member('01')), (pg_temp.member('02')) $$,
  'due: whoever''s membership ended more than 5 years ago, the longest ended first. Not on the '
    || 'last day, nor a current member, one who rejoined, an account that never had a membership, '
    || 'one with a role, or one with a payment on the review list; a closed flag holds nobody back'
);

select results_eq(
  $$ select * from public.former_members_to_delete('2001-06-16 04:59:59+00') $$,
  $$ values (pg_temp.member('04')), (pg_temp.member('01')), (pg_temp.member('02')) $$,
  'at 11:59 PM it is still the last day in the Ozarks (June 16 in UTC)'
);

select results_eq(
  $$ select * from public.former_members_to_delete('2001-06-16 05:00:00+00') $$,
  $$
    values
      (pg_temp.member('04')), (pg_temp.member('01')), (pg_temp.member('02')), (pg_temp.member('03'))
  $$,
  'at midnight in the Ozarks the last day is over'
);

select results_eq(
  $$ select * from public.former_members_to_delete('2001-06-15 04:59:59+00') $$,
  $$ values (pg_temp.member('04')) $$,
  'a membership that ended on June 14, at any hour, stays through June 14 five years later'
);

select results_eq(
  $$
    select last_day, pg_temp.goes_on(last_day)
    from unnest(array[
      '1995-12-31', '1996-02-10', '1996-02-28', '1996-02-29', '1996-05-29', '1998-02-28'
    ]::date[]) as last_day
  $$,
  $$
    values
      ('1995-12-31'::date, '2001-01-01'::date), ('1996-02-10', '2001-02-11'),
      ('1996-02-28', '2001-03-01'), ('1996-02-29', '2001-03-01'), ('1996-05-29', '2001-05-30'),
      ('1998-02-28', '2003-03-01')
  $$,
  'the records go the day after the same date 5 years later, however many leap days are in between; '
    || 'February 29 counts as February 28'
);

select is_empty(
  $$
    select * from public.former_members_to_delete(now() + interval '10 years') as due (id)
    where due.id = pg_temp.member('11')
  $$,
  'a time ahead of the database''s clock counts as now, so nobody is due early'
);

-- Whoever isn't due keeps everything, even when the job asks for them by name: it lists the members
-- first, and one can renew before their turn.

select is(
  public.delete_former_member(pg_temp.member(n), '2001-06-15 13:00:00+00'),
  false,
  'not deleted: ' || about
)
from test_members
where n in ('03', '05', '06', '07', '08', '09', '10')
order by n;

select is(
  public.delete_former_member(pg_temp.member('11'), now() + interval '10 years'),
  false,
  'not deleted by a clock that runs ahead: Ended a year ago'
);

select results_eq(
  $$
    select
      (
        select count(*)::integer from public.profiles
        where id::text like '00000000-0000-4000-8a70-%'
      ),
      (
        select count(*)::integer from public.payments
        where id::text like '00000000-0000-4000-8a80-%' and profile_id is not null
      ),
      (
        select count(*)::integer from public.listing_photo_deletions
        where photo_path like '00000000-0000-4000-8a70-%'
      ),
      (
        select count(*)::integer from public.gig_sender_removals
        where profile_id::text like '00000000-0000-4000-8a70-%'
      )
  $$,
  $$ values (12, 7, 0, 0) $$,
  'so far every account and payment is still there, and no photo or account is noted'
);

-- The first member's records go.

select is(
  public.delete_former_member(pg_temp.member('01'), '2001-06-15 13:00:00+00'),
  true,
  'a member who is due is deleted'
);

select results_eq(
  $$
    select id, profile_id, recorded_by
    from public.payments
    where id::text like '00000000-0000-4000-8a80-%'
    order by id
  $$,
  $$
    values
      (pg_temp.payment('03'), pg_temp.member('04'), null::uuid),
      (pg_temp.payment('05'), pg_temp.member('05'), null),
      (pg_temp.payment('06'), pg_temp.member('06'), null),
      (pg_temp.payment('09'), pg_temp.member('09'), null),
      (pg_temp.payment('10'), pg_temp.member('10'), null)
  $$,
  'their payments are gone, not left without a member; one they recorded for someone else stays, '
    || 'without their name'
);

reset role;

select results_eq(
  $$
    select
      (select count(*)::integer from auth.users where id = pg_temp.member('01')),
      (select count(*)::integer from auth.identities where user_id = pg_temp.member('01')),
      (select count(*)::integer from auth.sessions where user_id = pg_temp.member('01')),
      (select count(*)::integer from public.profiles where id = pg_temp.member('01')),
      (select count(*)::integer from public.membership_emails where profile_id = pg_temp.member('01')),
      (
        select count(*)::integer from public.email_address_changes
        where profile_id = pg_temp.member('01')
      ),
      (select count(*)::integer from public.gig_submissions where profile_id = pg_temp.member('01')),
      (select count(*)::integer from public.venue_directors where profile_id = pg_temp.member('01')),
      (select count(*)::integer from public.listings where profile_id = pg_temp.member('01')),
      (select count(*)::integer from public.artist_listings where profile_id = pg_temp.member('01'))
  $$,
  $$ values (0, 0, 0, 0, 0, 0, 0, 0, 0, 0) $$,
  'their account is gone, with its sign-ins, profile, email records, address changes, gig '
    || 'submissions, venue links, listings and artist listing'
);

select results_eq(
  $$
    select id from auth.audit_log_entries
    where id::text like '00000000-0000-4000-8a70-%'
      or payload::text like '%test.former01@example.com%'
  $$,
  $$ values (pg_temp.member('05')) $$,
  'so is what Auth logged about them, their own sign-ins and what staff did to their account; '
    || 'another member''s stays'
);

set local role service_role;

select results_eq(
  $$
    select photo_path from public.listing_photo_deletions
    where photo_path like '00000000-0000-4000-8a70-%'
    order by photo_path
  $$,
  $$
    values
      (pg_temp.photo('01', '01')), (pg_temp.photo('01', '02')), (pg_temp.photo('01', '06'))
  $$,
  'their photos are noted for the job to delete, the one no listing shows too, and nobody else''s'
);

select results_eq(
  $$
    select profile_id from public.gig_sender_removals
    where profile_id::text like '00000000-0000-4000-8a70-%'
  $$,
  $$ values (pg_temp.member('01')) $$,
  'their account is noted, for the job to take their name off the gigs they sent'
);

select results_eq(
  $$
    select subscriber_id from public.mailerlite_subscribers where profile_id = pg_temp.member('01')
  $$,
  $$ values ('test-former-01') $$,
  'their MailerLite record stays, for the next sync to take them out of the member groups'
);

select is(
  public.delete_former_member(pg_temp.member('01'), '2001-06-15 13:00:00+00'),
  false,
  'deleting them again finds them gone'
);

-- Noted by an earlier run, and still in Storage.
insert into public.listing_photo_deletions (photo_path) values (pg_temp.photo('02', '03'));

select is(
  public.delete_former_member(pg_temp.member('02'), '2001-06-15 13:00:00+00'),
  true,
  'a photo that is noted already doesn''t stop the deletion'
);

select results_eq(
  $$
    select id from public.profiles where id::text like '00000000-0000-4000-8a70-%' order by id
  $$,
  $$ select pg_temp.member(n) from test_members where n not in ('01', '02') order by n $$,
  'everyone else is still there'
);

select results_eq(
  $$
    select profile_id from public.gig_sender_removals
    where profile_id::text like '00000000-0000-4000-8a70-%'
    order by profile_id
  $$,
  $$ values (pg_temp.member('01')), (pg_temp.member('02')) $$,
  'each deleted account is noted once, and nobody else''s'
);

reset role;

-- All or nothing. Here something refuses to let go of the account, after its payments are deleted.
insert into public.gig_submissions (profile_id) values (pg_temp.member('04'));
create function pg_temp.refuse() returns trigger
language plpgsql
as $$ begin raise exception 'refused'; end $$;
create trigger refuse before delete on public.gig_submissions
  for each row execute function pg_temp.refuse();

set local role service_role;

select throws_ok(
  $$ select public.delete_former_member(pg_temp.member('04'), '2001-06-15 13:00:00+00') $$,
  'P0001', 'refused',
  'an account that can''t be deleted is an error'
);

select results_eq(
  $$
    select due.id, p.id
    from public.former_members_to_delete('2001-06-15 13:00:00+00') as due (id)
    join public.payments as p on p.profile_id = due.id
    where due.id = pg_temp.member('04')
  $$,
  $$ values (pg_temp.member('04'), pg_temp.payment('03')) $$,
  'the payments stay with the account then, and the next run finds the member due again'
);

select is_empty(
  $$ select from public.gig_sender_removals where profile_id = pg_temp.member('04') $$,
  'and their account isn''t noted: nobody takes the name of a member who is still there off a gig'
);

reset role;

select * from finish();
rollback;
