-- The daily job's membership statuses and emails (backlog E-2): refresh_membership_statuses(),
-- due_membership_emails() and the membership_emails claims, in
-- supabase/migrations/20261126143035_membership_emails.sql; the refresh as
-- 20261126163935_membership_status_from_row.sql replaced it, with private.membership_status_at();
-- and due_membership_emails() as 20261130165800_renewal_reminders_setting.sql replaced it (members
-- on auto-renew get the reminders too, and the setting "Zeffy sends renewal reminders" turns them
-- off), then 20261204023700_lapsed_note_waits_for_review.sql (no lapsed note while the member's
-- payment waits on the review list) and 20261204050700_reminders_wait_for_review.sql (no reminder
-- to renew then either). membership_status_race_test.sql runs the refresh against a renewal in
-- another session.
--
-- The functions take the time to work from as a parameter: these tests pass a fake clock in June
-- 2031, far from the fixture members' dates, so only the test members below are due. 2031-06-15
-- 13:00 UTC is 8 AM on June 15 in the Ozarks (Central Daylight Time, UTC-5). The job runs as the
-- service role, so the tests do too. due_membership_emails' second argument is true while the site
-- sends the renewal reminders, false while Zeffy sends them.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-8930- (8931- for those with a payment on the review list); the last two digits
-- name them below.
begin;
select plan(54);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('00000000-0000-4000-8930-000000000001', 'test.reminder-30@example.com',
    '{"first_name": "Jordan"}'),
  ('00000000-0000-4000-8930-000000000002', 'test.reminder-30-late@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000003', 'test.ends-in-31@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000004', 'test.reminder-8@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000005', 'test.last-reminder-7@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000006', 'test.ends-today@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000007', 'test.auto-renew-30@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000008', 'test.auto-renew-7@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000009', 'test.lapsed-14@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000010', 'test.lapsed-20@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000011', 'test.lapsed-21@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000012', 'test.lapsed-13@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000013', 'test.lapsed-14-auto-renew@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000014', 'test.ended-just-now@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000015', 'test.never-paid@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000016', 'test.no-level@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000017', 'test.active@example.com', '{}'),
  ('00000000-0000-4000-8930-000000000018', 'test.lapsed-long-ago@example.com', '{}');

-- Memberships, as server code writes them. Times are UTC; the comments give the day in the
-- Ozarks and how many days that is from June 15, 2031.
update public.profiles as p
set
  level = m.level::public.membership_level,
  expires_at = m.expires_at::timestamptz,
  auto_renew = m.auto_renew,
  status = m.status::public.membership_status
from (
  values
    -- July 15, 6 PM: 30 days.
    ('01', 'artist', '2031-07-15 23:00+00', false, null),
    -- July 15, 11:30 PM: still 30 days in the Ozarks, though it's July 16 in UTC.
    ('02', 'individual', '2031-07-16 04:30+00', false, null),
    -- July 16, 12:30 AM: 31 days. Its status starts wrong.
    ('03', 'sponsor', '2031-07-16 05:30+00', false, 'expiring'),
    -- June 23: 8 days. The first reminder wasn't sent on its day.
    ('04', 'artist', '2031-06-23 17:00+00', false, null),
    -- June 22: 7 days.
    ('05', 'sponsor', '2031-06-22 17:00+00', false, null),
    -- Today, 10 AM: two hours after the job runs.
    ('06', 'artist', '2031-06-15 15:00+00', false, null),
    -- 30 and 7 days, on yearly auto-renew.
    ('07', 'artist', '2031-07-15 23:00+00', true, null),
    ('08', 'artist', '2031-06-22 17:00+00', true, null),
    -- Ended June 1: 14 days ago. Its status starts wrong.
    ('09', 'artist', '2031-06-01 17:00+00', false, 'active'),
    -- Ended May 26 and May 25: 20 and 21 days ago.
    ('10', 'artist', '2031-05-26 17:00+00', false, null),
    ('11', 'artist', '2031-05-25 17:00+00', false, null),
    -- Ended June 2: 13 days ago.
    ('12', 'artist', '2031-06-02 17:00+00', false, null),
    -- Ended 14 days ago, still on auto-renew (its renewal payment failed).
    ('13', 'individual', '2031-06-01 17:00+00', true, null),
    -- Ended at the very moment the job runs.
    ('14', 'artist', '2031-06-15 13:00+00', false, null),
    -- 15 never paid: no level, no expires_at, no status.
    ('15', null, null, false, null),
    -- An expiry without a level.
    ('16', null, '2031-07-15 23:00+00', false, null),
    -- January 1, 2032, and January 1, 2030. Their statuses start wrong.
    ('17', 'artist', '2032-01-01 18:00+00', false, 'lapsed'),
    ('18', 'artist', '2030-01-01 18:00+00', false, 'active')
) as m (n, level, expires_at, auto_renew, status)
where p.id = ('00000000-0000-4000-8930-0000000000' || m.n)::uuid;

-- Who can reach the table and the functions. The behaviour tests below cover what they do.

select policies_are(
  'public', 'membership_emails', array[]::name[],
  'membership_emails has no policies: only the service role, which bypasses row level security, '
    || 'reads and writes it'
);

select table_privs_are(
  'public', 'membership_emails', 'anon', array[]::text[],
  'visitors have no privileges on membership_emails'
);

select table_privs_are(
  'public', 'membership_emails', 'authenticated', array[]::text[],
  'members have no privileges on membership_emails'
);

select function_privs_are(
  'public', 'due_membership_emails', array['timestamp with time zone', 'boolean'], 'anon',
  array[]::text[],
  'visitors can''t call due_membership_emails'
);

select function_privs_are(
  'public', 'due_membership_emails', array['timestamp with time zone', 'boolean'],
  'authenticated', array[]::text[],
  'members can''t call due_membership_emails'
);

select hasnt_function(
  'public', 'due_membership_emails', array['timestamp with time zone'],
  'the old due_membership_emails, which left out members on auto-renew, is gone'
);

select function_privs_are(
  'public', 'refresh_membership_statuses', array['timestamp with time zone'], 'anon',
  array[]::text[],
  'visitors can''t call refresh_membership_statuses'
);

select function_privs_are(
  'public', 'refresh_membership_statuses', array['timestamp with time zone'], 'authenticated',
  array[]::text[],
  'members can''t call refresh_membership_statuses'
);

select function_privs_are(
  'public', 'due_membership_emails', array['timestamp with time zone', 'boolean'],
  'service_role', array['EXECUTE'],
  'the service role can call due_membership_emails'
);

select function_privs_are(
  'public', 'refresh_membership_statuses', array['timestamp with time zone'], 'service_role',
  array['EXECUTE'],
  'the service role can call refresh_membership_statuses'
);

select function_privs_are(
  'private', 'membership_status_at', array['timestamp with time zone', 'timestamp with time zone'],
  'anon', array[]::text[],
  'visitors can''t call membership_status_at'
);

select function_privs_are(
  'private', 'membership_status_at', array['timestamp with time zone', 'timestamp with time zone'],
  'authenticated', array[]::text[],
  'members can''t call membership_status_at'
);

select function_privs_are(
  'private', 'membership_status_at', array['timestamp with time zone', 'timestamp with time zone'],
  'service_role', array['EXECUTE'],
  'the service role can call membership_status_at, which the refresh calls with its rights'
);

set local role service_role;

-- Statuses. The first refresh also moves every fixture member to lapsed (it's 2031): the rows
-- below are the test members only.

select lives_ok(
  $$ select * from public.refresh_membership_statuses('2031-06-15 13:00:00+00') $$,
  'the service role can refresh the statuses'
);

select bag_eq(
  $$
    select right(id::text, 2), status::text
    from public.profiles
    where id::text like '00000000-0000-4000-8930-%'
  $$,
  $$
    values
      ('01', 'expiring'), ('02', 'expiring'), ('03', 'active'), ('04', 'expiring'),
      ('05', 'expiring'), ('06', 'expiring'), ('07', 'expiring'), ('08', 'expiring'),
      ('09', 'lapsed'), ('10', 'lapsed'), ('11', 'lapsed'), ('12', 'lapsed'), ('13', 'lapsed'),
      ('14', 'lapsed'), ('15', null), ('16', 'expiring'), ('17', 'active'), ('18', 'lapsed')
  $$,
  'a membership is lapsed from expires_at (no grace period), expiring when it ends within 30 days '
    || 'on the Society''s calendar (auto-renew or not), and active otherwise; a member who never '
    || 'paid keeps no status'
);

select is_empty(
  $$ select * from public.refresh_membership_statuses('2031-06-15 13:00:00+00') $$,
  'refreshing again at the same time changes nothing'
);

select is(
  (
    select array_agg(new_status::text || ' ' || members)
    from public.refresh_membership_statuses('2031-06-16 04:59:59+00')
  ),
  array['lapsed 1'],
  'by 11:59 PM on June 15 only the membership that ended at 10 AM has moved, to lapsed'
);

select is_empty(
  $$
    select from public.profiles
    where id = '00000000-0000-4000-8930-000000000003' and status <> 'active'
  $$,
  'a membership ending in 31 days on the Society''s calendar is still active'
);

-- Emails due on June 15, whatever the time of day in the Ozarks.

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-15 13:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8930-%'
  $$,
  $$
    values
      ('01', 'renewal_reminder'), ('02', 'renewal_reminder'), ('04', 'renewal_reminder'),
      ('07', 'renewal_reminder'),
      ('05', 'renewal_last_reminder'), ('06', 'renewal_last_reminder'),
      ('08', 'renewal_last_reminder'),
      ('09', 'membership_lapsed'), ('10', 'membership_lapsed'), ('13', 'membership_lapsed')
  $$,
  'due on June 15: the first reminder from 30 to 8 days before, the last reminder from 7 days '
    || 'before until the membership ends (on auto-renew or not), and the lapsed note from 14 to 20 '
    || 'days after; nothing for 31 days before, 13 or 21 days after, or without a level'
);

select results_eq(
  $$
    select email, first_name, level::text, expires_at, auto_renew
    from public.due_membership_emails('2031-06-15 13:00:00+00', true)
    where profile_id = '00000000-0000-4000-8930-000000000001'
  $$,
  $$
    values (
      'test.reminder-30@example.com', 'Jordan', 'artist', '2031-07-15 23:00+00'::timestamptz, false
    )
  $$,
  'each due email comes with what its template needs: the address, first name, level, expiry and '
    || 'whether the membership renews by itself'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text, auto_renew
    from public.due_membership_emails('2031-06-15 13:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8930-%' and auto_renew
  $$,
  $$
    values
      ('07', 'renewal_reminder', true), ('08', 'renewal_last_reminder', true),
      ('13', 'membership_lapsed', true)
  $$,
  'a member on auto-renew is marked as such, so the job sends them a notice that the membership '
    || 'renews by itself instead of a reminder to pay'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-15 13:00:00+00', false)
    where profile_id::text like '00000000-0000-4000-8930-%'
  $$,
  $$ values ('09', 'membership_lapsed'), ('10', 'membership_lapsed'), ('13', 'membership_lapsed') $$,
  'while Zeffy sends the renewal reminders, no reminder is due, for anyone; the lapsed notes are'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-15 13:00:00+00', null)
    where profile_id::text like '00000000-0000-4000-8930-%'
  $$,
  $$ values ('09', 'membership_lapsed'), ('10', 'membership_lapsed'), ('13', 'membership_lapsed') $$,
  'a setting nobody passed (null) counts as Zeffy sending the reminders: no reminder is due'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-16 04:59:59+00', true)
    where profile_id::text like '00000000-0000-4000-8930-%'
  $$,
  $$
    values
      ('01', 'renewal_reminder'), ('02', 'renewal_reminder'), ('04', 'renewal_reminder'),
      ('07', 'renewal_reminder'),
      ('05', 'renewal_last_reminder'), ('08', 'renewal_last_reminder'),
      ('09', 'membership_lapsed'), ('10', 'membership_lapsed'), ('13', 'membership_lapsed')
  $$,
  'at 11:59 PM it is still June 15 in the Ozarks (June 16 in UTC): the same emails are due, less '
    || 'the last reminder for the membership that ended at 10 AM'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-16 05:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8930-%'
  $$,
  $$
    values
      ('01', 'renewal_reminder'), ('02', 'renewal_reminder'), ('03', 'renewal_reminder'),
      ('07', 'renewal_reminder'),
      ('04', 'renewal_last_reminder'), ('05', 'renewal_last_reminder'),
      ('08', 'renewal_last_reminder'),
      ('09', 'membership_lapsed'), ('12', 'membership_lapsed'), ('13', 'membership_lapsed')
  $$,
  'at midnight in the Ozarks every count moves on a day: 31 days becomes 30, 8 becomes 7, 13 days '
    || 'after becomes 14 and 20 becomes 21'
);

-- Claims: the job inserts a row before sending, and skips an email whose row exists.

select results_eq(
  $$
    insert into public.membership_emails (profile_id, kind, expires_at)
    values ('00000000-0000-4000-8930-000000000001', 'renewal_reminder', '2031-07-15 23:00+00')
    on conflict (profile_id, kind, expires_at) do nothing
    returning profile_id
  $$,
  $$ values ('00000000-0000-4000-8930-000000000001'::uuid) $$,
  'the service role claims an email by inserting its row'
);

select is_empty(
  $$
    insert into public.membership_emails (profile_id, kind, expires_at)
    values ('00000000-0000-4000-8930-000000000001', 'renewal_reminder', '2031-07-15 23:00+00')
    on conflict (profile_id, kind, expires_at) do nothing
    returning profile_id
  $$,
  'a second claim of the same email gets nothing, so a second run doesn''t send it'
);

select throws_ok(
  $$
    insert into public.membership_emails (profile_id, kind, expires_at)
    values ('00000000-0000-4000-8930-000000000001', 'renewal_reminder', '2031-07-15 23:00+00')
  $$,
  '23505', null,
  'one email of each kind per membership period'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-15 14:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8930-%'
  $$,
  $$
    values
      ('02', 'renewal_reminder'), ('04', 'renewal_reminder'), ('07', 'renewal_reminder'),
      ('05', 'renewal_last_reminder'), ('06', 'renewal_last_reminder'),
      ('08', 'renewal_last_reminder'),
      ('09', 'membership_lapsed'), ('10', 'membership_lapsed'), ('13', 'membership_lapsed')
  $$,
  'a claimed email is no longer due when the job runs again the same day'
);

-- The job claims the notice it sends a member on auto-renew under the reminder's kind. When the
-- member then turns auto-renew off, the reminder to pay isn't due as well.
insert into public.membership_emails (profile_id, kind, expires_at, sent_at, provider_id)
values (
  '00000000-0000-4000-8930-000000000007', 'renewal_reminder', '2031-07-15 23:00+00',
  '2031-06-15 13:00:01+00', 'test-notice-id'
);

select is_empty(
  $$
    select from public.due_membership_emails('2031-06-15 14:00:00+00', true)
    where profile_id = '00000000-0000-4000-8930-000000000007'
  $$,
  'a claimed notice is no longer due either'
);

reset role;
update public.profiles
set auto_renew = false
where id = '00000000-0000-4000-8930-000000000007';
set local role service_role;

select is_empty(
  $$
    select from public.due_membership_emails('2031-06-15 14:00:00+00', true)
    where profile_id = '00000000-0000-4000-8930-000000000007'
  $$,
  'a member gets one 30-day email: after the notice, turning auto-renew off doesn''t bring the '
    || 'reminder to pay as well'
);

insert into public.membership_emails (profile_id, kind, expires_at, sent_at, provider_id)
values (
  '00000000-0000-4000-8930-000000000004', 'renewal_reminder', '2031-06-23 17:00+00',
  '2031-06-15 13:00:01+00', 'test-email-id'
);

select results_eq(
  $$
    select kind::text
    from public.due_membership_emails('2031-06-16 05:00:00+00', true)
    where profile_id = '00000000-0000-4000-8930-000000000004'
  $$,
  $$ values ('renewal_last_reminder') $$,
  'a sent first reminder doesn''t stop the last reminder a week before'
);

reset role;
update public.profiles
set expires_at = '2031-07-14 23:00+00'
where id = '00000000-0000-4000-8930-000000000001';
set local role service_role;

select results_eq(
  $$
    select kind::text
    from public.due_membership_emails('2031-06-15 13:00:00+00', true)
    where profile_id = '00000000-0000-4000-8930-000000000001'
  $$,
  $$ values ('renewal_reminder') $$,
  'a claim covers one membership end: when expires_at moves, the emails for the new end are due'
);

reset role;

-- A payment waiting on the review list. The member it names has paid, so nothing asks them to pay
-- until staff have dealt with it: no lapsed note, and no reminder to renew. 01 to 05 have one that
-- holds the note back, and 11 to 19 are each one step from it. The memberships of 21 to 25, with a
-- payment waiting too, haven't ended yet. 30 is staff.

insert into auth.users (id, email)
select ('00000000-0000-4000-8931-0000000000' || n)::uuid, 'test.waiting-' || n || '@example.com'
from unnest(array[
  '01', '02', '03', '04', '05', '11', '12', '13', '14', '15', '16', '17', '18', '19', '21', '22',
  '23', '24', '25', '30'
]) as n;

insert into public.user_roles (profile_id, role)
values ('00000000-0000-4000-8931-000000000030', 'membership_manager');

-- They ended June 1, 14 days ago, but for 04 (May 26: 20 days ago, the note's last day), 21 and 23
-- (30 days left), and 22, 24 and 25 (7 days left). 01, 02, 12, 15, 23 and 24 are on yearly
-- auto-renew.
update public.profiles as p
set
  level = 'artist',
  joined_at = '2029-06-01 17:00+00',
  expires_at = case
    when right(p.id::text, 2) = '04' then '2031-05-26 17:00+00'
    when right(p.id::text, 2) in ('21', '23') then '2031-07-15 23:00+00'
    when right(p.id::text, 2) in ('22', '24', '25') then '2031-06-22 17:00+00'
    else '2031-06-01 17:00+00'
  end::timestamptz,
  auto_renew = right(p.id::text, 2) in ('01', '02', '12', '15', '23', '24')
where p.id::text like '00000000-0000-4000-8931-%' and right(p.id::text, 2) <> '30';

set local role service_role;

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text, auto_renew
    from public.due_membership_emails('2031-06-15 13:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8931-00000000000%'
      or profile_id::text like '00000000-0000-4000-8931-00000000002%'
  $$,
  $$
    values
      ('01', 'membership_lapsed', true), ('02', 'membership_lapsed', true),
      ('03', 'membership_lapsed', false), ('04', 'membership_lapsed', false),
      ('05', 'membership_lapsed', false),
      ('21', 'renewal_reminder', false), ('22', 'renewal_last_reminder', false),
      ('23', 'renewal_reminder', true), ('24', 'renewal_last_reminder', true),
      ('25', 'renewal_last_reminder', false)
  $$,
  'with no payment on the review list, the first five get the lapsed note and the others the '
    || 'reminder (or, on auto-renew, the notice) for their day'
);

-- Flagged as the webhook flags them: 01's renewal, taken under the address they signed in with
-- before; 02's, at a rate that isn't in the level mapping; 03's, paid a week early; 04's, paid after
-- the end; 05's, paid six months before the end to the second. 21 to 25 have paid early too.
select is(
  (
    select array_agg(distinct flagged.outcome)
    from (
      values
        ('01', 'unmatched', 'artist', '2031-06-01 17:05+00'),
        ('02', 'unmapped_rate', null, '2031-06-01 17:05+00'),
        ('03', 'unmatched', 'artist', '2031-05-25 17:00+00'),
        ('04', 'unmapped_rate', null, '2031-06-10 17:00+00'),
        ('05', 'unmatched', 'artist', '2030-12-01 17:00+00'),
        ('21', 'unmatched', 'artist', '2031-06-10 17:00+00'),
        ('22', 'unmapped_rate', null, '2031-06-10 17:00+00'),
        ('23', 'unmatched', 'artist', '2031-06-10 17:00+00'),
        ('24', 'unmapped_rate', null, '2031-06-10 17:00+00'),
        ('25', 'unmatched', 'artist', '2031-06-10 17:00+00')
    ) as paid (n, reason, level, paid_at)
    cross join lateral public.flag_zeffy_payment(
      'test-waiting-' || paid.n,
      paid.reason::public.payment_review_reason,
      ('00000000-0000-4000-8931-0000000000' || paid.n)::uuid,
      paid.level::public.membership_level,
      5000,
      'usd',
      paid.paid_at::timestamptz,
      '{"status": "succeeded"}'
    ) as flagged
  ),
  array['flagged'],
  'their payments go to the review list'
);

select is_empty(
  $$
    select right(due.profile_id::text, 2), due.kind::text, setting.reminders
    from (values (true), (false)) as setting (reminders)
    cross join lateral public.due_membership_emails('2031-06-15 13:00:00+00', setting.reminders) as due
    where due.profile_id::text like '00000000-0000-4000-8931-00000000000%'
  $$,
  'no lapsed note while the member''s payment waits on the review list: on auto-renew or not, for '
    || 'its rate or its address, paid before the membership ended or after, whoever sends the '
    || 'reminders'
);

select bag_eq(
  $$
    select setting.reminders, right(due.profile_id::text, 2), due.kind::text, due.auto_renew
    from (values (true), (false)) as setting (reminders)
    cross join lateral
      public.due_membership_emails('2031-06-15 13:00:00+00', setting.reminders) as due
    where due.profile_id::text like '00000000-0000-4000-8931-00000000002%'
  $$,
  $$
    values
      (true, '23', 'renewal_reminder', true), (true, '24', 'renewal_last_reminder', true)
  $$,
  'nor a reminder to renew, 30 or 7 days before the end; a member on auto-renew still gets the '
    || 'notices, which ask for nothing, unless Zeffy sends the reminders'
);

-- Each of these differs from 03's in one thing. 19 has none of their own; the last names nobody.
reset role;
insert into public.payments (
  zeffy_payment_id, profile_id, kind, amount_cents, paid_at, level, period_end, review_reason,
  flagged_at, reviewed_at, reviewed_by, review_outcome
)
select
  'test-waiting-' || paid.n, member.id, paid.kind::public.payment_kind, 5000,
  paid.paid_at::timestamptz, 'artist', paid.period_end::timestamptz,
  paid.reason::public.payment_review_reason, '2031-06-02 09:00+00',
  case when paid.closed is not null then '2031-06-03 09:00+00'::timestamptz end,
  case
    when paid.closed is not null then '00000000-0000-4000-8931-000000000030'::uuid
  end,
  paid.closed::public.payment_review_outcome
from (
  values
    ('11', 'zeffy', '2030-12-01 16:59:59+00', null, 'unmatched', null),
    ('12', 'zeffy', '2031-05-25 17:00+00', null, 'refunded', null),
    ('13', 'zeffy', '2031-05-25 17:00+00', null, 'dispute_lost', null),
    ('14', 'zeffy', '2031-05-25 17:00+00', null, 'deleted', null),
    ('15', 'zeffy', '2031-05-25 17:00+00', null, 'unmatched', 'resolved'),
    ('16', 'zeffy', '2031-05-25 17:00+00', null, 'unmapped_rate', 'dismissed'),
    ('17', 'zeffy', '2031-05-25 17:00+00', '2031-06-01 17:00+00', 'unmatched', null),
    ('18', 'import', '2031-05-25 17:00+00', null, 'unmatched', null),
    ('nobody', 'zeffy', '2031-05-25 17:00+00', null, 'unmatched', null)
) as paid (n, kind, paid_at, period_end, reason, closed)
left join public.profiles as member
  on member.id::text = '00000000-0000-4000-8931-0000000000' || paid.n;
set local role service_role;

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-15 13:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8931-00000000001%'
  $$,
  $$
    values
      ('11', 'membership_lapsed'), ('12', 'membership_lapsed'), ('13', 'membership_lapsed'),
      ('14', 'membership_lapsed'), ('15', 'membership_lapsed'), ('16', 'membership_lapsed'),
      ('17', 'membership_lapsed'), ('18', 'membership_lapsed'), ('19', 'membership_lapsed')
  $$,
  'the lapsed note goes out when the payment was made more than six months before the end, when it '
    || 'was refunded, lost in a dispute or deleted, when its flag is closed, when it changed a '
    || 'membership, when it isn''t Zeffy''s, and when it isn''t the member''s'
);

-- The same rows on May 25, a week before these memberships ended.
select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-05-25 18:00:00+00', true)
    where profile_id::text in (
        '00000000-0000-4000-8931-000000000003', '00000000-0000-4000-8931-000000000005'
      )
      or profile_id::text like '00000000-0000-4000-8931-00000000001%'
  $$,
  $$
    values
      ('11', 'renewal_last_reminder'), ('12', 'renewal_last_reminder'),
      ('13', 'renewal_last_reminder'), ('14', 'renewal_last_reminder'),
      ('15', 'renewal_last_reminder'), ('16', 'renewal_last_reminder'),
      ('17', 'renewal_last_reminder'), ('18', 'renewal_last_reminder'),
      ('19', 'renewal_last_reminder')
  $$,
  'the same payments hold a reminder back as the lapsed note (03''s and 05''s), and no others'
);

-- The membership manager closes 01's, 04's, 21's and 22's flags without applying the payments, and
-- applies 02's and 25's. The others still wait.
reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8931-000000000030", "role": "authenticated"}';
update public.payments
set
  reviewed_at = now(),
  reviewed_by = (select auth.uid()),
  review_outcome = case
    when zeffy_payment_id in ('test-waiting-01', 'test-waiting-21') then 'resolved'
    else 'dismissed'
  end::public.payment_review_outcome
where zeffy_payment_id in (
  'test-waiting-01', 'test-waiting-04', 'test-waiting-21', 'test-waiting-22'
);
reset role;
reset request.jwt.claims;
set local role service_role;

select is(
  (
    select array_agg(paid.n || ' ' || applied.outcome order by paid.n)
    from (
      values
        ('02', '2031-06-01 17:00+00', '2032-06-01 17:00+00', true, '2031-06-01 17:05+00'),
        ('25', '2031-06-22 17:00+00', '2032-06-22 17:00+00', false, '2031-06-10 17:00+00')
    ) as paid (n, expires_at_was, period_end, auto_renew, paid_at)
    cross join lateral public.apply_zeffy_payment(
      'test-waiting-' || paid.n,
      ('00000000-0000-4000-8931-0000000000' || paid.n)::uuid,
      paid.expires_at_was::timestamptz,
      paid.period_end::timestamptz,
      'artist',
      paid.auto_renew,
      5000,
      'usd',
      paid.paid_at::timestamptz,
      null,
      null,
      '{"status": "succeeded"}',
      '00000000-0000-4000-8931-000000000030'
    ) as applied
  ),
  array['02 applied', '25 applied'],
  'the payments staff apply from the review list renew the memberships'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text, auto_renew
    from public.due_membership_emails('2031-06-15 14:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8931-00000000000%'
  $$,
  $$ values ('01', 'membership_lapsed', true), ('04', 'membership_lapsed', false) $$,
  'once staff close the flag without applying the payment, the note goes out on the next run, as '
    || 'late as its last day; none once the payment is applied'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text
    from public.due_membership_emails('2031-06-16 13:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8931-00000000000%'
  $$,
  $$ values ('01', 'membership_lapsed') $$,
  'but not after its days, 14 to 20 after the membership ended'
);

insert into public.membership_emails (profile_id, kind, expires_at)
values ('00000000-0000-4000-8931-000000000001', 'membership_lapsed', '2031-06-01 17:00+00');

select is_empty(
  $$
    select from public.due_membership_emails('2031-06-16 13:00:00+00', true)
    where profile_id = '00000000-0000-4000-8931-000000000001'
  $$,
  'and it goes out once, as any other lapsed note'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text, auto_renew
    from public.due_membership_emails('2031-06-15 14:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8931-00000000002%'
  $$,
  $$
    values
      ('21', 'renewal_reminder', false), ('22', 'renewal_last_reminder', false),
      ('23', 'renewal_reminder', true), ('24', 'renewal_last_reminder', true)
  $$,
  'the reminder goes out on the next run too, once staff close the flag without applying the '
    || 'payment; none once the payment is applied'
);

select bag_eq(
  $$
    select right(profile_id::text, 2), kind::text, auto_renew
    from public.due_membership_emails('2031-07-08 13:00:00+00', true)
    where profile_id::text like '00000000-0000-4000-8931-00000000002%'
  $$,
  $$
    values
      ('21', 'renewal_last_reminder', false), ('22', 'membership_lapsed', false),
      ('23', 'renewal_last_reminder', true)
  $$,
  'a run three weeks later sends what''s due by then, not the reminder whose days are over: the '
    || 'last reminder to 21, with 7 days left, and the lapsed note to 22, whose membership has '
    || 'ended (but not to 24, whose payment still waits)'
);

select results_eq(
  $$
    select kind::text, expires_at
    from public.due_membership_emails('2032-06-15 13:00:00+00', true)
    where profile_id = '00000000-0000-4000-8931-000000000025'
  $$,
  $$ values ('renewal_last_reminder', '2032-06-22 17:00+00'::timestamptz) $$,
  'once the payment is applied, the reminders come before the new end'
);

reset role;

-- Members and visitors can't read or write the claims or call the functions.

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8930-000000000001", "role": "authenticated"}';

select throws_ok(
  $$ select * from public.membership_emails $$,
  '42501', null,
  'a member can''t read membership_emails, not even their own'
);

select throws_ok(
  $$
    insert into public.membership_emails (profile_id, kind, expires_at)
    values ('00000000-0000-4000-8930-000000000002', 'renewal_reminder', '2031-07-16 04:30+00')
  $$,
  '42501', null,
  'a member can''t claim an email, which would stop it being sent'
);

select throws_ok(
  $$ select * from public.due_membership_emails('2031-06-15 13:00:00+00', true) $$,
  '42501', null,
  'a member can''t list the emails due, with other members'' addresses'
);

select throws_ok(
  $$ select * from public.refresh_membership_statuses('2031-06-15 13:00:00+00') $$,
  '42501', null,
  'a member can''t refresh the statuses'
);

reset role;
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select throws_ok(
  $$ select * from public.membership_emails $$,
  '42501', null,
  'a visitor can''t read membership_emails'
);

select throws_ok(
  $$ select * from public.due_membership_emails('2031-06-15 13:00:00+00', true) $$,
  '42501', null,
  'a visitor can''t list the emails due'
);

select throws_ok(
  $$ select * from public.refresh_membership_statuses('2031-06-15 13:00:00+00') $$,
  '42501', null,
  'a visitor can''t refresh the statuses'
);

reset role;

-- Deleting a member deletes their claims.

delete from auth.users where id = '00000000-0000-4000-8930-000000000001';

select is_empty(
  $$
    select from public.membership_emails
    where profile_id = '00000000-0000-4000-8930-000000000001'
  $$,
  'deleting a member deletes their membership_emails rows'
);

select * from finish();
rollback;
