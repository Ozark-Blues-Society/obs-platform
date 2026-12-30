-- Auto-renew following a renewal the member cancels in Zeffy (op-0vy.54):
-- supabase/migrations/20261130084000_zeffy_renewal_follow.sql. follow_zeffy_renewal sets a member's
-- auto_renew from a payment applied before and read again from Zeffy, only when it's their latest
-- payment, and changes nothing else; zeffy_renewals_to_check lists the payments the nightly
-- reconciliation reads again. Both are for the service role only.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-89e0- (the other test files use 8900- to 89d0-, the fixtures 8100- and 8200-).
-- Their memberships end in 2091, so no other member on the stack falls in the windows asked for.
-- "Now" is 2091-06-01 12:00 UTC throughout.
begin;
select plan(42);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-89e0-000000000001', 'test.renewals.ada@example.com'),
  ('00000000-0000-4000-89e0-000000000002', 'test.renewals.ben@example.com'),
  ('00000000-0000-4000-89e0-000000000003', 'test.renewals.cleo@example.com'),
  ('00000000-0000-4000-89e0-000000000004', 'test.renewals.dee@example.com'),
  ('00000000-0000-4000-89e0-000000000005', 'test.renewals.eve@example.com'),
  ('00000000-0000-4000-89e0-000000000006', 'test.renewals.fay@example.com'),
  ('00000000-0000-4000-89e0-000000000007', 'test.renewals.gus@example.com'),
  ('00000000-0000-4000-89e0-000000000008', 'test.renewals.hal@example.com');

-- Ada, Ben, Dee, Eve, Fay, Gus and Hal are on auto-renew; Cleo isn't. Ada's membership ends in 20
-- days, Ben's in 34, Cleo's in 10, Dee's in 40, Fay's in 25 and Gus's in 5; Eve's ended yesterday;
-- Hal's ends in 2093.
update public.profiles as p
set level = 'artist', status = 'expiring', auto_renew = m.auto_renew, expires_at = m.expires_at,
  joined_at = '2089-06-21 12:00+00'
from (
  values
    ('00000000-0000-4000-89e0-000000000001'::uuid, true, '2091-06-21 12:00+00'::timestamptz),
    ('00000000-0000-4000-89e0-000000000002'::uuid, true, '2091-07-05 12:00+00'::timestamptz),
    ('00000000-0000-4000-89e0-000000000003'::uuid, false, '2091-06-11 12:00+00'::timestamptz),
    ('00000000-0000-4000-89e0-000000000004'::uuid, true, '2091-07-11 12:00+00'::timestamptz),
    ('00000000-0000-4000-89e0-000000000005'::uuid, true, '2091-05-31 12:00+00'::timestamptz),
    ('00000000-0000-4000-89e0-000000000006'::uuid, true, '2091-06-26 12:00+00'::timestamptz),
    ('00000000-0000-4000-89e0-000000000007'::uuid, true, '2091-06-06 12:00+00'::timestamptz),
    ('00000000-0000-4000-89e0-000000000008'::uuid, true, '2093-01-15 12:00+00'::timestamptz)
) as m (id, auto_renew, expires_at)
where p.id = m.id;

insert into public.payments (
  zeffy_payment_id, profile_id, kind, amount_cents, paid_at, level, period_end, review_reason,
  flagged_at, zeffy_details, renewal_checked_at
)
values
  -- Ada's first year, and her renewal: the latest payment she has.
  ('test-ren-ada-old', '00000000-0000-4000-89e0-000000000001', 'zeffy', 5000,
    '2089-06-21 12:00+00', 'artist', '2090-06-21 12:00+00', null, null, '{"status": "succeeded"}',
    null),
  ('test-ren-ada-latest', '00000000-0000-4000-89e0-000000000001', 'zeffy', 5000,
    '2090-06-21 12:00+00', 'artist', '2091-06-21 12:00+00', null, null, '{"status": "succeeded"}',
    null),
  -- A newer payment of Ada's on the review list, never applied: it decides nothing.
  ('test-ren-ada-flagged', '00000000-0000-4000-89e0-000000000001', 'zeffy', 3000,
    '2091-01-01 12:00+00', null, null, 'unmapped_rate', '2091-01-01 13:00+00', null, null),
  -- Ben's, read again two days ago.
  ('test-ren-ben', '00000000-0000-4000-89e0-000000000002', 'zeffy', 5000,
    '2090-07-05 12:00+00', 'artist', '2091-07-05 12:00+00', null, null, null,
    '2091-05-30 12:00+00'),
  ('test-ren-cleo', '00000000-0000-4000-89e0-000000000003', 'zeffy', 5000,
    '2090-06-11 12:00+00', 'artist', '2091-06-11 12:00+00', null, null, null, null),
  ('test-ren-dee', '00000000-0000-4000-89e0-000000000004', 'zeffy', 5000,
    '2090-07-11 12:00+00', 'artist', '2091-07-11 12:00+00', null, null, null, null),
  ('test-ren-eve', '00000000-0000-4000-89e0-000000000005', 'zeffy', 5000,
    '2090-05-31 12:00+00', 'artist', '2091-05-31 12:00+00', null, null, null, null),
  -- Fay's Zeffy payment, and a check after it.
  ('test-ren-fay', '00000000-0000-4000-89e0-000000000006', 'zeffy', 5000,
    '2090-06-26 12:00+00', 'artist', '2091-06-26 12:00+00', null, null, null, null),
  -- Applied for a member whose profile was deleted since.
  ('test-ren-orphan', null, 'zeffy', 5000,
    '2090-06-01 12:00+00', 'artist', '2091-06-01 12:00+00', null, null, null, null),
  -- Hal's Zeffy subscription payment; a check comes after it (below).
  ('test-ren-hal', '00000000-0000-4000-89e0-000000000008', 'zeffy', 5000,
    '2091-01-15 12:00+00', 'artist', '2092-01-15 12:00+00', null, null, null, null);

insert into public.payments (profile_id, kind, amount_cents, paid_at, level, period_end)
values
  ('00000000-0000-4000-89e0-000000000006', 'check', 5000, '2090-08-01 12:00+00', 'artist',
    '2091-06-26 12:00+00');

-- Hal's check, which the website wrote to Zeffy (A-1): it carries the Zeffy id of that payment.
insert into public.payments (
  zeffy_payment_id, profile_id, kind, amount_cents, paid_at, level, period_end, in_zeffy
)
values
  ('test-ren-hal-manual', '00000000-0000-4000-89e0-000000000008', 'check', 5000,
    '2091-03-01 12:00+00', 'artist', '2093-01-15 12:00+00', true);

-- Who can reach them

select has_column(
  'public', 'payments', 'renewal_checked_at',
  'payments records when the reconciliation last read a payment again for its renewal'
);

select col_type_is(
  'public', 'payments', 'renewal_checked_at', 'timestamp with time zone',
  'renewal_checked_at is a timestamptz'
);

select col_is_null(
  'public', 'payments', 'renewal_checked_at',
  'renewal_checked_at is null until the payment is first read again'
);

select column_privs_are(
  'public', 'payments', 'renewal_checked_at', 'authenticated', array['SELECT'],
  'signed-in users may read renewal_checked_at where the policy lets them, and never change it'
);

select function_privs_are(
  'public', 'follow_zeffy_renewal', array['text', 'boolean', 'jsonb'], 'anon', array[]::text[],
  'visitors can''t call follow_zeffy_renewal'
);

select function_privs_are(
  'public', 'follow_zeffy_renewal', array['text', 'boolean', 'jsonb'], 'authenticated',
  array[]::text[],
  'signed-in users can''t call follow_zeffy_renewal'
);

select function_privs_are(
  'public', 'follow_zeffy_renewal', array['text', 'boolean', 'jsonb'], 'service_role',
  array['EXECUTE'],
  'server code with the service role calls follow_zeffy_renewal'
);

select function_privs_are(
  'public', 'zeffy_renewals_to_check', array['timestamptz', 'timestamptz', 'integer'], 'anon',
  array[]::text[],
  'visitors can''t call zeffy_renewals_to_check'
);

select function_privs_are(
  'public', 'zeffy_renewals_to_check', array['timestamptz', 'timestamptz', 'integer'],
  'authenticated', array[]::text[],
  'signed-in users can''t call zeffy_renewals_to_check'
);

select function_privs_are(
  'public', 'zeffy_renewals_to_check', array['timestamptz', 'timestamptz', 'integer'],
  'service_role', array['EXECUTE'],
  'server code with the service role calls zeffy_renewals_to_check'
);

select is(
  (select bool_or(prosecdef) from pg_proc
   where oid in (
     'public.follow_zeffy_renewal(text, boolean, jsonb)'::regprocedure,
     'public.zeffy_renewals_to_check(timestamptz, timestamptz, integer)'::regprocedure
   )),
  false,
  'both run with the caller''s rights (SECURITY INVOKER)'
);

-- The renewals the reconciliation reads again, as the service role

set local role service_role;

select results_eq(
  $$
    select zeffy_payment_id
    from public.zeffy_renewals_to_check('2091-06-01 12:00+00', '2091-07-06 12:00+00', 10)
  $$,
  array['test-ren-ada-latest', 'test-ren-fay', 'test-ren-ben'],
  'the members on auto-renew whose membership ends in the next 35 days: those never read again '
    || 'first, the soonest first, then the one read longest ago'
);

select results_eq(
  $$
    select payment_id, profile_id
    from public.zeffy_renewals_to_check('2091-06-01 12:00+00', '2091-07-06 12:00+00', 1)
  $$,
  $$
    select id, profile_id from public.payments where zeffy_payment_id = 'test-ren-ada-latest'
  $$,
  'each with the payment''s row and the member, and no more than the limit'
);

select is_empty(
  $$
    select 1
    from public.zeffy_renewals_to_check('2091-06-01 12:00+00', '2091-07-06 12:00+00', 10)
    where zeffy_payment_id in (
      'test-ren-cleo', 'test-ren-dee', 'test-ren-eve', 'test-ren-ada-old', 'test-ren-ada-flagged'
    )
      or profile_id = '00000000-0000-4000-89e0-000000000007'
  $$,
  'not a member off auto-renew, one ending later or already ended, one with no applied payment, '
    || 'nor a payment older than the latest or one never applied'
);

select results_eq(
  $$
    select zeffy_payment_id
    from public.zeffy_renewals_to_check('2091-06-21 12:00+00', '2091-07-11 12:00+00', 10)
  $$,
  array['test-ren-fay', 'test-ren-dee', 'test-ren-ben'],
  'a membership ending at the window''s end is in it, one ending at its start isn''t'
);

select results_eq(
  $$
    select pay.kind::text
    from public.zeffy_renewals_to_check('2091-06-01 12:00+00', '2091-07-06 12:00+00', 10) as due
    join public.payments as pay on pay.id = due.payment_id
    where due.profile_id = '00000000-0000-4000-89e0-000000000006'
  $$,
  array['zeffy'],
  'a member''s latest Zeffy payment, though a check came after it'
);

reset role;
update public.payments
set renewal_checked_at = '2091-05-31 12:00+00'
where zeffy_payment_id = 'test-ren-ada-latest';
set local role service_role;

select results_eq(
  $$
    select zeffy_payment_id
    from public.zeffy_renewals_to_check('2091-06-01 12:00+00', '2091-07-06 12:00+00', 10)
  $$,
  array['test-ren-fay', 'test-ren-ben', 'test-ren-ada-latest'],
  'once read again, a payment waits behind those read longer ago'
);

-- Following a payment read again, as the service role

select results_eq(
  $$
    select * from public.follow_zeffy_renewal(
      'test-ren-ada-latest', false, '{"status": "stopped"}'
    )
  $$,
  $$ values ('changed'::text, '00000000-0000-4000-89e0-000000000001'::uuid) $$,
  'the member''s latest payment, read again with its renewal stopped, says auto_renew changed'
);

select results_eq(
  $$
    select auto_renew, level::text, status::text, expires_at, joined_at
    from public.profiles where id = '00000000-0000-4000-89e0-000000000001'
  $$,
  $$
    values (false, 'artist', 'expiring', '2091-06-21 12:00+00'::timestamptz,
      '2089-06-21 12:00+00'::timestamptz)
  $$,
  'auto_renew is off, and the level, status, expiry and join date stay as they were'
);

select results_eq(
  $$
    select zeffy_details, period_end, level::text, review_reason::text, flagged_at, welcome_due
    from public.payments where zeffy_payment_id = 'test-ren-ada-latest'
  $$,
  $$
    values ('{"status": "stopped"}'::jsonb, '2091-06-21 12:00+00'::timestamptz, 'artist',
      null::text, null::timestamptz, false)
  $$,
  'the payment keeps what Zeffy says now, its period and level stand, and it isn''t flagged'
);

select ok(
  exists (
    select 1
    from pg_locks
    where locktype = 'advisory'
      and pid = pg_backend_pid()
      and granted
      and objsubid = 1
      and (classid::bigint << 32) | objid::bigint
        = hashtextextended('public.payments test-ren-ada-latest', 0)
  ),
  'it takes the payment''s lock, as apply_zeffy_payment does, until the transaction ends'
);

select results_eq(
  $$
    select * from public.follow_zeffy_renewal(
      'test-ren-ada-latest', false, '{"status": "stopped"}'
    )
  $$,
  $$ values ('unchanged'::text, '00000000-0000-4000-89e0-000000000001'::uuid) $$,
  'read again with nothing new, it changes nothing'
);

select results_eq(
  $$
    select * from public.follow_zeffy_renewal(
      'test-ren-ada-latest', true, '{"status": "succeeded"}'
    )
  $$,
  $$ values ('changed'::text, '00000000-0000-4000-89e0-000000000001'::uuid) $$,
  'a subscription active again turns auto_renew back on'
);

select is(
  (select auto_renew from public.profiles where id = '00000000-0000-4000-89e0-000000000001'),
  true,
  'and auto_renew is on'
);

select results_eq(
  $$
    select * from public.follow_zeffy_renewal(
      'test-ren-ada-old', false, '{"status": "stopped", "first": true}'
    )
  $$,
  $$ values ('unchanged'::text, '00000000-0000-4000-89e0-000000000001'::uuid) $$,
  'an older payment than the member''s latest decides nothing'
);

select results_eq(
  $$
    select p.auto_renew, pay.zeffy_details
    from public.profiles as p
    join public.payments as pay on pay.profile_id = p.id
    where p.id = '00000000-0000-4000-89e0-000000000001'
      and pay.zeffy_payment_id = 'test-ren-ada-old'
  $$,
  $$ values (true, '{"status": "stopped", "first": true}'::jsonb) $$,
  'so auto_renew stays on, though the older payment keeps what Zeffy says about it now'
);

select results_eq(
  $$
    select * from public.follow_zeffy_renewal('test-ren-ada-flagged', false, '{"status": "x"}')
  $$,
  $$ values ('not_applied'::text, null::uuid) $$,
  'a payment never applied is none of its business'
);

select results_eq(
  $$
    select pay.zeffy_details, pay.review_reason::text, pay.period_end, p.auto_renew
    from public.payments as pay
    join public.profiles as p on p.id = pay.profile_id
    where pay.zeffy_payment_id = 'test-ren-ada-flagged'
  $$,
  $$ values (null::jsonb, 'unmapped_rate', null::timestamptz, true) $$,
  'and nothing is written: not the payment, not the member'
);

select results_eq(
  $$ select * from public.follow_zeffy_renewal('test-ren-unknown', false, '{}') $$,
  $$ values ('not_applied'::text, null::uuid) $$,
  'nor is a payment the site never recorded'
);

select is_empty(
  $$ select 1 from public.payments where zeffy_payment_id = 'test-ren-unknown' $$,
  'and no row is made for it'
);

select results_eq(
  $$ select * from public.follow_zeffy_renewal('test-ren-orphan', false, '{"status": "x"}') $$,
  $$ values ('not_applied'::text, null::uuid) $$,
  'a payment whose member''s profile was deleted has no auto-renew to follow'
);

select is(
  (select zeffy_details from public.payments where zeffy_payment_id = 'test-ren-orphan'),
  null,
  'and stays as it was'
);

select results_eq(
  $$ select * from public.follow_zeffy_renewal('test-ren-fay', false, '{"status": "stopped"}') $$,
  $$ values ('changed'::text, '00000000-0000-4000-89e0-000000000006'::uuid) $$,
  'a Zeffy payment with a check applied after it is still the member''s latest Zeffy payment, '
    || 'and decides: a check has no subscription (apply_zeffy_payment''s rule)'
);

select is(
  (select auto_renew from public.profiles where id = '00000000-0000-4000-89e0-000000000006'),
  false,
  'so the renewal Fay cancelled in Zeffy turns her auto-renew off'
);

select results_eq(
  $$
    select * from public.follow_zeffy_renewal(
      'test-ren-hal-manual', false, '{"type": "manual", "refund_status": "full"}'
    )
  $$,
  $$ values ('unchanged'::text, '00000000-0000-4000-89e0-000000000008'::uuid) $$,
  'a check the website wrote to Zeffy decides nothing, though it''s the member''s latest payment '
    || 'and carries the Zeffy id (a refund of it comes here)'
);

select results_eq(
  $$
    select p.auto_renew, pay.zeffy_details
    from public.profiles as p
    join public.payments as pay on pay.profile_id = p.id
    where p.id = '00000000-0000-4000-89e0-000000000008'
      and pay.zeffy_payment_id = 'test-ren-hal-manual'
  $$,
  $$ values (true, '{"type": "manual", "refund_status": "full"}'::jsonb) $$,
  'so Hal''s auto-renew stays on with his Zeffy subscription, and the check keeps what Zeffy '
    || 'says about it now'
);

select results_eq(
  $$
    select * from public.follow_zeffy_renewal('test-ren-cleo', true, '{"status": "succeeded"}')
  $$,
  $$ values ('changed'::text, '00000000-0000-4000-89e0-000000000003'::uuid) $$,
  'it follows a member off auto-renew too'
);

reset role;

-- The other members' memberships are untouched by all of it.
select results_eq(
  $$
    select id, auto_renew, expires_at
    from public.profiles
    where id in (
      '00000000-0000-4000-89e0-000000000002', '00000000-0000-4000-89e0-000000000004',
      '00000000-0000-4000-89e0-000000000005', '00000000-0000-4000-89e0-000000000007'
    )
    order by id
  $$,
  $$
    values
      ('00000000-0000-4000-89e0-000000000002'::uuid, true, '2091-07-05 12:00+00'::timestamptz),
      ('00000000-0000-4000-89e0-000000000004'::uuid, true, '2091-07-11 12:00+00'::timestamptz),
      ('00000000-0000-4000-89e0-000000000005'::uuid, true, '2091-05-31 12:00+00'::timestamptz),
      ('00000000-0000-4000-89e0-000000000007'::uuid, true, '2091-06-06 12:00+00'::timestamptz)
  $$,
  'no other member''s auto-renew or expiry changed'
);

-- Nobody else can call them, whatever row level security would allow.
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89e0-000000000001", "role": "authenticated"}';

select throws_ok(
  $$ select * from public.follow_zeffy_renewal('test-ren-ada-latest', false, '{}') $$,
  '42501',
  null,
  'a member can''t turn their own auto-renew off through it'
);

select throws_ok(
  $$ select * from public.zeffy_renewals_to_check('2091-06-01 12:00+00', '2091-07-06 12:00+00', 10) $$,
  '42501',
  null,
  'nor list the renewals'
);

select throws_ok(
  $$
    update public.payments set renewal_checked_at = now()
    where zeffy_payment_id = 'test-ren-ada-latest'
  $$,
  '42501',
  null,
  'nor change when their payment was read again'
);

reset role;

select is(
  (select auto_renew from public.profiles where id = '00000000-0000-4000-89e0-000000000001'),
  true,
  'and Ada''s auto-renew is as it was'
);

select * from finish();
rollback;
