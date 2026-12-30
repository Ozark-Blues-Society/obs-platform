-- The ClubExpress import (backlog G-1): supabase/migrations/20261211030000_clubexpress_import.sql.
-- record_import_payment is for the importer, with the service role, only; then what it records and
-- changes, that running it again changes nothing, that it leaves a membership the member already
-- has, and that a member reads their own import payment and nobody else's. payments_test.sql covers
-- who reads payments in general.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-8a20- (the other test files use 8900- to 8a10-, the fixtures 8100- to 8300-).
begin;
select plan(23);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-8a20-000000000001', 'test.import.ada@example.com'),
  ('00000000-0000-4000-8a20-000000000002', 'test.import.ben@example.com'),
  ('00000000-0000-4000-8a20-000000000003', 'test.import.cleo@example.com'),
  ('00000000-0000-4000-8a20-000000000004', 'test.import.dee@example.com'),
  ('00000000-0000-4000-8a20-000000000005', 'test.import.eli@example.com');

-- Ada signed in before the import and wrote her first name and phone; staff left her a note. Cleo
-- joined on Zeffy before the import, with a Zeffy payment. Dee wrote her last name, and her profile
-- says auto-renew without a membership (it shouldn't happen; the import turns it off whatever it
-- found).
update public.profiles
set first_name = 'Ada', phone = '(479) 555-0161', notes = 'Asked about the jam night.'
where id = '00000000-0000-4000-8a20-000000000001';

update public.profiles
set level = 'artist', expires_at = '2027-06-01 17:00+00', joined_at = '2026-06-01 17:00+00',
  status = 'active'
where id = '00000000-0000-4000-8a20-000000000003';

insert into public.payments (
  profile_id, kind, amount_cents, paid_at, level, period_end, zeffy_payment_id
)
values (
  '00000000-0000-4000-8a20-000000000003', 'zeffy', 5000, '2026-06-01 17:00+00', 'artist',
  '2027-06-01 17:00+00', 'test-import-cleo'
);

update public.profiles set auto_renew = true, last_name = 'Dunn'
where id = '00000000-0000-4000-8a20-000000000004';

-- Who can call it

select is(
  array[
    has_function_privilege('anon', 'public.record_import_payment(uuid, public.membership_level, '
      || 'timestamptz, timestamptz, timestamptz, text, text, text)', 'execute'),
    has_function_privilege('authenticated', 'public.record_import_payment(uuid, '
      || 'public.membership_level, timestamptz, timestamptz, timestamptz, text, text, text)',
      'execute'),
    has_function_privilege('service_role', 'public.record_import_payment(uuid, '
      || 'public.membership_level, timestamptz, timestamptz, timestamptz, text, text, text)',
      'execute')
  ],
  array[false, false, true],
  'only the service role can call record_import_payment'
);

select is(
  (select prosecdef from pg_proc where oid = 'public.record_import_payment'::regproc),
  false,
  'it runs with the caller''s rights (SECURITY INVOKER)'
);

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a20-000000000002", "role": "authenticated"}';

select throws_ok(
  $$
    select * from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000002', 'sponsor', '2030-12-31 23:59:59.999-06',
      '2029-12-01 18:00+00', '2015-01-01 18:00+00', 'Ben', 'Hart', null
    )
  $$,
  '42501', null,
  'a member can''t import a membership for themselves through the Data API'
);

reset role;

-- What it records

set local role service_role;

select throws_ok(
  $$
    select * from public.record_import_payment(
      '00000000-0000-4000-8a20-0000000000ff', 'artist', '2027-03-31 23:59:59.999-05',
      '2026-04-01 17:00+00', '2019-03-14 17:00+00', null, null, null
    )
  $$,
  'P0002', null,
  'it needs the member''s profile'
);

select throws_ok(
  $$
    select * from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000002', null, '2027-03-31 23:59:59.999-05',
      '2026-04-01 17:00+00', '2019-03-14 17:00+00', null, null, null
    )
  $$,
  '22023', null,
  'and a level, an expiry and both days'
);

select results_eq(
  $$
    select outcome, expires_at
    from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000002', 'artist', '2030-03-31 23:59:59.999-05',
      '2029-04-01 17:00+00', '2019-03-14 17:00+00', '  Ben ', 'Hart', '(479) 555-0162'
    )
  $$,
  $$ values ('imported', '2030-03-31 23:59:59.999-05'::timestamptz) $$,
  'a member with no membership is imported, with the export''s expiry'
);

select results_eq(
  $$
    select first_name, last_name, phone, level::text, status::text, expires_at, joined_at,
      auto_renew, notes
    from public.profiles
    where id = '00000000-0000-4000-8a20-000000000002'
  $$,
  $$
    values ('Ben', 'Hart', '(479) 555-0162', 'artist', 'active',
      '2030-03-31 23:59:59.999-05'::timestamptz, '2019-03-14 17:00+00'::timestamptz, false,
      null::text)
  $$,
  'the profile gets the level, the expiry and its status, the join day, and the names and phone'
);

select results_eq(
  $$
    select kind::text, amount_cents, currency, paid_at, level::text, period_end, welcome_due,
      in_zeffy, zeffy_payment_id, review_reason::text, recorded_by
    from public.payments
    where profile_id = '00000000-0000-4000-8a20-000000000002'
  $$,
  $$
    values ('import', 0, 'usd', '2029-04-01 17:00+00'::timestamptz, 'artist',
      '2030-03-31 23:59:59.999-05'::timestamptz, false, true, null::text, null::text, null::uuid)
  $$,
  'and one payment records it: nothing paid to the website, no welcome email due'
);

select results_eq(
  $$
    select outcome, expires_at
    from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000001', 'individual', '2027-03-31 23:59:59.999-05',
      '2026-04-01 17:00+00', '2018-02-02 18:00+00', 'Adelaide', 'Moss', '479-555-0199'
    )
  $$,
  $$ values ('imported', '2027-03-31 23:59:59.999-05'::timestamptz) $$,
  'a member who signed in before the import is imported too'
);

select results_eq(
  $$
    select first_name, last_name, phone, notes
    from public.profiles
    where id = '00000000-0000-4000-8a20-000000000001'
  $$,
  $$ values ('Ada', 'Moss', '(479) 555-0161', 'Asked about the jam night.') $$,
  'what the member wrote stays, only the blanks are filled in, and the staff note is left alone'
);

-- Running it again

select results_eq(
  $$
    select outcome, payment_id, expires_at
    from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000002', 'sponsor', '2031-12-31 23:59:59.999-06',
      '2031-01-01 18:00+00', '2010-01-01 18:00+00', 'Benedict', 'Other', '479-555-0198'
    )
  $$,
  $$
    select 'already_imported', id, '2030-03-31 23:59:59.999-05'::timestamptz
    from public.payments
    where profile_id = '00000000-0000-4000-8a20-000000000002'
  $$,
  'a member imported before is already imported, whatever is passed the second time'
);

select results_eq(
  $$
    select count(*)::integer, min(level::text), min(period_end)
    from public.payments
    where profile_id = '00000000-0000-4000-8a20-000000000002'
  $$,
  $$ values (1, 'artist', '2030-03-31 23:59:59.999-05'::timestamptz) $$,
  'and still has the one payment'
);

select results_eq(
  $$
    select first_name, last_name, level::text, expires_at, joined_at
    from public.profiles
    where id = '00000000-0000-4000-8a20-000000000002'
  $$,
  $$
    values ('Ben', 'Hart', 'artist', '2030-03-31 23:59:59.999-05'::timestamptz,
      '2019-03-14 17:00+00'::timestamptz)
  $$,
  'and an unchanged profile'
);

select throws_ok(
  $$
    insert into public.payments (profile_id, kind, amount_cents, paid_at, level, period_end)
    values ('00000000-0000-4000-8a20-000000000002', 'import', 0, now(), 'artist', now())
  $$,
  '23505', null,
  'the database itself keeps a member to one import payment'
);

-- A membership the member has already

select results_eq(
  $$
    select outcome, payment_id, expires_at
    from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000003', 'individual', '2027-03-31 23:59:59.999-05',
      '2026-04-01 17:00+00', '2019-03-14 17:00+00', 'Cleo', 'Ray', null
    )
  $$,
  $$ values ('has_membership', null::uuid, '2027-06-01 17:00+00'::timestamptz) $$,
  'a member who joined on Zeffy before the import has a membership already'
);

select results_eq(
  $$
    select p.level::text, p.expires_at, p.joined_at, p.first_name,
      (select count(*)::integer from public.payments as pay where pay.profile_id = p.id)
    from public.profiles as p
    where p.id = '00000000-0000-4000-8a20-000000000003'
  $$,
  $$
    values ('artist', '2027-06-01 17:00+00'::timestamptz, '2026-06-01 17:00+00'::timestamptz,
      null::text, 1)
  $$,
  'and nothing changes for them'
);

-- Status, and automatic renewal

select results_eq(
  $$
    select outcome from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000004', 'artist', now() + interval '10 days',
      now() - interval '355 days', '2020-01-05 18:00+00', 'Dee', 'Doe', null
    )
  $$,
  $$ values ('imported') $$,
  'a membership ending in 10 days is imported'
);

select results_eq(
  $$
    select status::text, auto_renew, last_name
    from public.profiles
    where id = '00000000-0000-4000-8a20-000000000004'
  $$,
  $$ values ('expiring', false, 'Dunn') $$,
  'as expiring, by the daily job''s rule, without automatic renewal, and with her own last name'
);

select results_eq(
  $$
    select outcome from public.record_import_payment(
      '00000000-0000-4000-8a20-000000000005', 'individual', '2024-05-31 23:59:59.999-05',
      '2023-06-01 17:00+00', '2015-05-10 17:00+00', 'Eli', null, null
    )
  $$,
  $$ values ('imported') $$,
  'a membership that ended in 2024 is imported'
);

select results_eq(
  $$
    select status::text, expires_at
    from public.profiles
    where id = '00000000-0000-4000-8a20-000000000005'
  $$,
  $$ values ('lapsed', '2024-05-31 23:59:59.999-05'::timestamptz) $$,
  'as lapsed, keeping the day it ended'
);

reset role;

-- Who reads an import payment

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a20-000000000002", "role": "authenticated"}';

select results_eq(
  $$ select profile_id::text, kind::text from public.payments order by profile_id $$,
  $$ values ('00000000-0000-4000-8a20-000000000002', 'import') $$,
  'a member reads their own import payment'
);

set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a20-000000000003", "role": "authenticated"}';

select is_empty(
  $$ select 1 from public.payments where kind = 'import' $$,
  'and no one else''s'
);

reset role;

select is(
  (
    select count(*)::integer
    from public.payments
    where kind = 'import' and profile_id::text like '00000000-0000-4000-8a20-%'
  ),
  4,
  'four members were imported, one payment each'
);

select * from finish();
rollback;
