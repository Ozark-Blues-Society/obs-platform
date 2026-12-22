-- Deleting the payments with no member 5 years after they were paid (decision 0034, item 2):
-- delete_payments_without_member(), in
-- supabase/migrations/20261222020000_five_year_deletion_details.sql.
--
-- A payment has no member when nobody matched it (staff closed it as unmatched on Payment review),
-- or once its member's account was deleted by hand (payments.profile_id is on delete set null). As
-- in former_member_deletion_test.sql, these tests pass a fake clock in 2001, so only the test
-- payments below can be due: 2001-06-15 13:00 UTC is 8 AM on June 15 in the Ozarks (Central
-- Daylight Time, UTC-5), and 5 years before is June 15, 1996. The job runs as the service role, so
-- the tests do too.
--
-- The test member is created here, inside the transaction. Its id starts 00000000-0000-4000-8aa0-,
-- the payments' 00000000-0000-4000-8ab0-; the last two digits name a payment below.
begin;
select plan(13);

create function pg_temp.payment(n text)
returns uuid
language sql
immutable
as $$ select ('00000000-0000-4000-8ab0-0000000000' || n)::uuid; $$;

-- The test payments still there, by number.
create function pg_temp.still_there()
returns setof text
language sql
as $$
  select right(id::text, 2) from public.payments where id::text like '00000000-0000-4000-8ab0-%';
$$;

insert into auth.users (id, email)
values ('00000000-0000-4000-8aa0-000000000001', 'test.paid@example.com');

-- With the buyer's details, as Zeffy gives them.
insert into public.payments (
  id, profile_id, kind, amount_cents, paid_at, level, zeffy_payment_id, zeffy_details,
  review_reason, flagged_at, reviewed_at, review_outcome
)
select
  pg_temp.payment(p.n), p.member,
  -- Any kind of payment can be left without its member: the first is a check.
  case when p.n = '01' then 'check' else 'zeffy' end::public.payment_kind,
  3000, p.paid_at, 'individual',
  'test-no-member-' || p.n, '{"buyer": {"email": "test.buyer@example.com"}}'::jsonb,
  p.reason::public.payment_review_reason, case when p.reason is not null then p.paid_at end,
  p.reviewed_at,
  case when p.reviewed_at is not null then 'dismissed'::public.payment_review_outcome end
from (
  values
    -- June 14, noon: 5 years were over yesterday. Its member's account was deleted by hand.
    ('01', null::uuid, '1996-06-14 17:00+00'::timestamptz, null, null::timestamptz),
    -- June 14, 11:59 PM, June 15 already in UTC. Staff closed it as unmatched.
    ('02', null, '1996-06-15 04:59:59+00', 'unmatched', '1996-06-20 17:00+00'),
    -- June 15, 12 AM: today is the last day of its 5 years.
    ('03', null, '1996-06-15 05:00+00', null, null),
    -- Waiting on the review list, however long.
    ('04', null, '1990-03-01 18:00+00', 'unmatched', null),
    ('05', null, '1990-03-01 18:00+00', 'refunded', null),
    -- A refund staff have dealt with.
    ('06', null, '1990-03-01 18:00+00', 'refunded', '1990-03-05 18:00+00'),
    -- A member's: it goes with the member, 5 years after their membership ends (decision 0033).
    ('07', '00000000-0000-4000-8aa0-000000000001', '1990-03-01 18:00+00', null, null),
    -- February 29: counts as February 28 in a year without a 29th.
    ('08', null, '1996-02-29 18:00+00', null, null),
    -- By the database's own clock, not the tests': its 5 years have 4 to go.
    ('09', null, now() - interval '1 year', null, null),
    -- February 28, 1996, noon: its 5 years have two February 29ths in them, so they're a day longer
    -- than the other test payments'. February 28, 2001 is their last day.
    ('10', null, '1996-02-28 18:00+00', null, null)
) as p (n, member, paid_at, reason, reviewed_at);

select function_privs_are(
  'public', 'delete_payments_without_member', array['timestamp with time zone'], role::name,
  case role when 'service_role' then array['EXECUTE'] else array[]::text[] end,
  'delete_payments_without_member is for the service role only: ' || role
)
from unnest(array['anon', 'authenticated', 'service_role']) as role;

set local role service_role;

select is(
  public.delete_payments_without_member('2001-02-28 18:00:00+00'),
  1,
  'on February 28, 2001, the payment with no member paid in 1990 goes, as its flag is closed'
);

select bag_eq(
  $$ select * from pg_temp.still_there() $$,
  $$ values ('01'), ('02'), ('03'), ('04'), ('05'), ('07'), ('08'), ('09'), ('10') $$,
  'not the ones still waiting on the review list, nor a member''s, nor any paid more recently: the '
    || 'one paid on February 28, 1996 has its last day'
);

select is(
  public.delete_payments_without_member('2001-03-01 06:00:00+00'),
  2,
  'at midnight on March 1 in the Ozarks, the ones paid on February 28 and 29, 1996 go: February 29 '
    || 'counts as February 28'
);

select is(
  public.delete_payments_without_member('2001-06-15 04:59:59+00'),
  0,
  'at 11:59 PM on June 14 in the Ozarks, the ones paid on June 14, 1996, at any hour, are still there'
);

select is(
  public.delete_payments_without_member('2001-06-15 13:00:00+00'),
  2,
  'on June 15 they go: the one whose member''s account was deleted, and the one closed as unmatched'
);

select bag_eq(
  $$ select * from pg_temp.still_there() $$,
  $$ values ('03'), ('04'), ('05'), ('07'), ('09') $$,
  'those two are gone'
);

select is(
  public.delete_payments_without_member('2001-06-16 04:59:59+00'),
  0,
  'one paid at midnight on June 15, 1996 stays through June 15, 2001'
);

select is(
  public.delete_payments_without_member('2001-06-16 05:00:00+00'),
  1,
  'and goes at midnight'
);

-- Staff close a flag that waited for years.
update public.payments
set reviewed_at = '2001-06-20 17:00+00', review_outcome = 'dismissed'
where id = pg_temp.payment('04');

select is(
  public.delete_payments_without_member('2001-06-21 17:00:00+00'),
  1,
  'once staff have closed its flag, a payment that waited goes on the next run'
);

do $$ begin perform public.delete_payments_without_member(now() + interval '10 years'); end $$;

select bag_eq(
  $$ select * from pg_temp.still_there() $$,
  $$ values ('05'), ('07'), ('09') $$,
  'a time ahead of the database''s clock counts as now, so none goes early; the one waiting and the '
    || 'member''s are still there'
);

reset role;

select * from finish();
rollback;
