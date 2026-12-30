-- Membership payments and the Zeffy webhook's event store (backlog M-5, decision 0007):
-- supabase/migrations/20261129223846_zeffy_payments.sql, with the payment's lock from
-- 20261130013856_zeffy_payment_lock.sql (op-0vy.43), and members_with_former_email from
-- 20261130184500_members_with_former_email.sql (op-0vy.58). A member reads only their own payments;
-- administrators and membership managers read all of them and close the open flags as themselves;
-- the event store and the functions are for the service role only. Then what the functions do.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-89b0- (the other test files use 8900- to 89a0-, the fixtures 8100- and 8200-).
-- To act as someone, a test switches to the authenticated role and sets the JWT claims, as the Data
-- API does for a request. The update checks return a constant, not a column: a statement that reads
-- a column also gets the SELECT policy as a filter, which would hide an UPDATE policy that lets too
-- many people in.
begin;
select plan(106);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-89b0-000000000001', 'test.payments.ada@example.com'),
  ('00000000-0000-4000-89b0-000000000002', 'test.payments.ben@example.com'),
  ('00000000-0000-4000-89b0-000000000003', 'test.payments.manager@example.com'),
  ('00000000-0000-4000-89b0-000000000004', 'test.payments.admin@example.com'),
  ('00000000-0000-4000-89b0-000000000005', 'test.payments.moderator@example.com'),
  ('00000000-0000-4000-89b0-000000000006', 'test.payments.cleo@example.com'),
  ('00000000-0000-4000-89b0-000000000007', 'test.payments.dee@example.com'),
  ('00000000-0000-4000-89b0-000000000008', 'test.payments.eve@example.com');

update public.profiles
set first_name = 'Ada', last_name = 'Lovell', level = 'artist', expires_at = '2027-03-14 15:00+00',
  joined_at = '2026-03-14 15:00+00'
where id = '00000000-0000-4000-89b0-000000000001';

insert into public.user_roles (profile_id, role)
values
  ('00000000-0000-4000-89b0-000000000003', 'membership_manager'),
  ('00000000-0000-4000-89b0-000000000004', 'admin'),
  ('00000000-0000-4000-89b0-000000000005', 'moderator');

insert into public.payments (
  zeffy_payment_id, profile_id, kind, amount_cents, paid_at, level, period_end, review_reason,
  flagged_at, reviewed_at, reviewed_by, review_outcome
)
values
  -- Ada's applied payment.
  ('test-pay-ada-1', '00000000-0000-4000-89b0-000000000001', 'zeffy', 5000,
    '2026-03-14 15:00+00', 'artist', '2027-03-14 15:00+00', null, null, null, null, null),
  -- Ada's payment with an unmapped rate, dismissed by the admin.
  ('test-pay-ada-2', '00000000-0000-4000-89b0-000000000001', 'zeffy', 3000,
    '2026-04-01 15:00+00', null, null, 'unmapped_rate', '2026-04-01 16:00+00',
    '2026-04-02 09:00+00', '00000000-0000-4000-89b0-000000000004', 'dismissed'),
  -- Ada's payment with an unmapped rate, still open.
  ('test-pay-ada-3', '00000000-0000-4000-89b0-000000000001', 'zeffy', 3000,
    '2026-05-01 15:00+00', null, null, 'unmapped_rate', '2026-05-01 16:00+00', null, null, null),
  -- Ben's payment, refunded in full after it was applied: open.
  ('test-pay-ben-1', '00000000-0000-4000-89b0-000000000002', 'zeffy', 50000,
    '2026-06-01 15:00+00', 'sponsor', '2027-06-01 15:00+00', 'refunded', '2026-06-03 10:00+00',
    null, null, null),
  -- A payment nobody could be matched to: open.
  ('test-pay-nobody', null, 'zeffy', 3000,
    '2026-07-01 15:00+00', 'individual', null, 'unmatched', '2026-07-01 16:00+00', null, null,
    null);

-- Who can reach the tables and the functions

select policies_are(
  'public', 'payments',
  array[
    'Read own payments; admins and membership managers read all',
    'Admins and membership managers review flagged payments'
  ],
  'payments has a policy for reading and one for closing flags'
);

select policies_are(
  'public', 'zeffy_events', array[]::name[],
  'zeffy_events has no policies: only the service role reaches it'
);

select table_privs_are(
  'public', 'payments', 'anon', array[]::text[],
  'visitors have no privileges on payments'
);

select table_privs_are(
  'public', 'payments', 'authenticated', array['SELECT'],
  'signed-in users may select payments, where the policy lets them'
);

select column_privs_are(
  'public', 'payments', 'reviewed_at', 'authenticated', array['SELECT', 'UPDATE'],
  'signed-in users may update the review columns, where the policy lets them'
);

select column_privs_are(
  'public', 'payments', 'amount_cents', 'authenticated', array['SELECT'],
  'and no other column'
);

select set_eq(
  $$
    select column_name::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name = 'payments'
      and grantee = 'authenticated'
      and privilege_type = 'UPDATE'
  $$,
  array['reviewed_at', 'reviewed_by', 'review_outcome'],
  'the three review columns are the only ones signed-in users may update'
);

select table_privs_are(
  'public', 'payments', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'server code with the service role reads and writes payments, and never truncates'
);

select table_privs_are(
  'public', 'zeffy_events', 'anon', array[]::text[],
  'visitors have no privileges on the event store'
);

select table_privs_are(
  'public', 'zeffy_events', 'authenticated', array[]::text[],
  'members have no privileges on the event store'
);

select table_privs_are(
  'public', 'zeffy_events', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'server code with the service role reads and writes the event store'
);

select is(
  array[
    has_function_privilege('anon', 'public.members_with_email(text)', 'execute'),
    has_function_privilege('authenticated', 'public.members_with_email(text)', 'execute'),
    has_function_privilege('service_role', 'public.members_with_email(text)', 'execute')
  ],
  array[false, false, true],
  'only the service role can call members_with_email'
);

select is(
  array[
    has_function_privilege('anon', 'public.members_with_former_email(text)', 'execute'),
    has_function_privilege('authenticated', 'public.members_with_former_email(text)', 'execute'),
    has_function_privilege('service_role', 'public.members_with_former_email(text)', 'execute')
  ],
  array[false, false, true],
  'only the service role can call members_with_former_email'
);

select is(
  array[
    has_function_privilege('anon', 'public.apply_zeffy_payment(text, uuid, timestamptz, '
      || 'timestamptz, public.membership_level, boolean, integer, text, timestamptz, text, text, '
      || 'jsonb, uuid)', 'execute'),
    has_function_privilege('authenticated', 'public.apply_zeffy_payment(text, uuid, timestamptz, '
      || 'timestamptz, public.membership_level, boolean, integer, text, timestamptz, text, text, '
      || 'jsonb, uuid)', 'execute'),
    has_function_privilege('service_role', 'public.apply_zeffy_payment(text, uuid, timestamptz, '
      || 'timestamptz, public.membership_level, boolean, integer, text, timestamptz, text, text, '
      || 'jsonb, uuid)', 'execute')
  ],
  array[false, false, true],
  'only the service role can call apply_zeffy_payment'
);

select is(
  array[
    has_function_privilege('anon', 'public.flag_zeffy_payment(text, public.payment_review_reason, '
      || 'uuid, public.membership_level, integer, text, timestamptz, jsonb)', 'execute'),
    has_function_privilege('authenticated', 'public.flag_zeffy_payment(text, '
      || 'public.payment_review_reason, uuid, public.membership_level, integer, text, '
      || 'timestamptz, jsonb)', 'execute'),
    has_function_privilege('service_role', 'public.flag_zeffy_payment(text, '
      || 'public.payment_review_reason, uuid, public.membership_level, integer, text, '
      || 'timestamptz, jsonb)', 'execute')
  ],
  array[false, false, true],
  'only the service role can call flag_zeffy_payment'
);

select is(
  array[
    has_function_privilege('anon', 'public.claim_zeffy_events(integer, integer, integer)',
      'execute'),
    has_function_privilege('authenticated', 'public.claim_zeffy_events(integer, integer, integer)',
      'execute'),
    has_function_privilege('service_role', 'public.claim_zeffy_events(integer, integer, integer)',
      'execute')
  ],
  array[false, false, true],
  'only the service role can call claim_zeffy_events'
);

-- What a payment can hold

select throws_ok(
  $$
    insert into public.payments (kind, amount_cents, paid_at)
    values ('zeffy', 3000, now())
  $$,
  '23514', null,
  'a Zeffy payment has Zeffy''s id'
);

select throws_ok(
  $$
    insert into public.payments (zeffy_payment_id, kind, amount_cents, paid_at)
    values ('test-pay-ada-1', 'zeffy', 3000, now())
  $$,
  '23505', null,
  'a Zeffy payment is recorded once'
);

select throws_ok(
  $$
    insert into public.payments (zeffy_payment_id, kind, amount_cents, paid_at, period_end)
    values ('test-pay-no-level', 'zeffy', 3000, now(), now() + interval '1 year')
  $$,
  '23514', null,
  'an applied payment has a level'
);

select throws_ok(
  $$
    insert into public.payments (zeffy_payment_id, kind, amount_cents, paid_at, review_reason)
    values ('test-pay-no-flag-time', 'zeffy', 3000, now(), 'unmatched')
  $$,
  '23514', null,
  'a flag has the time it was raised'
);

select throws_ok(
  $$
    insert into public.payments (
      zeffy_payment_id, kind, amount_cents, paid_at, review_reason, flagged_at, reviewed_at
    )
    values ('test-pay-no-outcome', 'zeffy', 3000, now(), 'unmatched', now(), now())
  $$,
  '23514', null,
  'a reviewed flag says how it was closed'
);

select throws_ok(
  $$
    insert into public.payments (zeffy_payment_id, kind, amount_cents, paid_at)
    values ('test-pay-negative', 'zeffy', -1, now())
  $$,
  '23514', null,
  'an amount can''t be negative'
);

select throws_ok(
  $$
    insert into public.payments (zeffy_payment_id, kind, amount_cents, currency, paid_at)
    values ('test-pay-currency', 'zeffy', 3000, 'USD', now())
  $$,
  '23514', null,
  'a currency is a lowercase ISO code, as Zeffy sends it'
);

insert into public.zeffy_events (id, type, payload)
values ('test-event-1', 'payment.completed', '{}');

select throws_ok(
  $$ insert into public.zeffy_events (id, type, payload) values ('test-event-1', 'x', '{}') $$,
  '23505', null,
  'an event is stored once, by Zeffy''s event id'
);

-- A visitor

set local role anon;

select throws_ok($$ select 1 from public.payments $$, '42501', null, 'a visitor can''t read payments');

select throws_ok(
  $$ select 1 from public.zeffy_events $$,
  '42501', null,
  'a visitor can''t read the event store'
);

reset role;

-- A member with no role

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89b0-000000000001", "role": "authenticated"}';

select results_eq(
  $$ select zeffy_payment_id from public.payments order by zeffy_payment_id $$,
  array['test-pay-ada-1', 'test-pay-ada-2', 'test-pay-ada-3'],
  'a member reads their own payments, flags included'
);

select throws_ok(
  $$ select 1 from public.zeffy_events $$,
  '42501', null,
  'a member can''t read the event store'
);

select throws_ok(
  $$
    insert into public.payments (zeffy_payment_id, kind, amount_cents, paid_at, profile_id)
    values ('test-pay-forged', 'zeffy', 3000, now(), '00000000-0000-4000-89b0-000000000001')
  $$,
  '42501', null,
  'a member can''t record a payment'
);

select throws_ok(
  $$ update public.payments set period_end = now() + interval '9 years' returning 1 $$,
  '42501', null,
  'a member can''t move their own period'
);

select is_empty(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = (select auth.uid()), review_outcome = 'dismissed'
    where zeffy_payment_id = 'test-pay-ada-3'
    returning 1
  $$,
  'a member can''t close a flag on their own payment'
);

select throws_ok(
  $$ delete from public.payments returning 1 $$,
  '42501', null,
  'a member can''t delete a payment'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89b0-000000000002", "role": "authenticated"}';

select results_eq(
  $$ select zeffy_payment_id from public.payments $$,
  array['test-pay-ben-1'],
  'another member reads only theirs'
);

reset role;

-- A moderator

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89b0-000000000005", "role": "authenticated"}';

select is_empty($$ select 1 from public.payments $$, 'a moderator reads no payments');

select is_empty(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = (select auth.uid()), review_outcome = 'resolved'
    where zeffy_payment_id = 'test-pay-nobody'
    returning 1
  $$,
  'a moderator can''t close a flag'
);

reset role;

-- A membership manager

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89b0-000000000003", "role": "authenticated"}';

select results_eq(
  $$ select count(*)::integer from public.payments $$,
  array[5],
  'a membership manager reads every payment'
);

select results_eq(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = (select auth.uid()), review_outcome = 'resolved'
    where zeffy_payment_id = 'test-pay-ben-1'
    returning 1
  $$,
  array[1],
  'a membership manager closes an open flag as resolved'
);

select is_empty(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = (select auth.uid()), review_outcome = 'dismissed'
    where zeffy_payment_id = 'test-pay-ben-1'
    returning 1
  $$,
  'a closed flag stays closed'
);

select is_empty(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = (select auth.uid()), review_outcome = 'resolved'
    where zeffy_payment_id = 'test-pay-ada-1'
    returning 1
  $$,
  'a payment with no flag has nothing to close'
);

select throws_ok(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = '00000000-0000-4000-89b0-000000000004',
      review_outcome = 'dismissed'
    where zeffy_payment_id = 'test-pay-nobody'
    returning 1
  $$,
  '42501', null,
  'a flag is closed in your own name only'
);

select throws_ok(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = (select auth.uid()), review_outcome = 'reprocessed'
    where zeffy_payment_id = 'test-pay-nobody'
    returning 1
  $$,
  '42501', null,
  'reprocessed is the site''s to record, not a person''s'
);

select throws_ok(
  $$ update public.payments set amount_cents = 1 where zeffy_payment_id = 'test-pay-nobody' $$,
  '42501', null,
  'a membership manager can''t change an amount'
);

reset role;

select results_eq(
  $$
    select reviewed_by::text, review_outcome::text
    from public.payments
    where zeffy_payment_id = 'test-pay-ben-1'
  $$,
  $$ values ('00000000-0000-4000-89b0-000000000003', 'resolved') $$,
  'the closed flag records who closed it and how'
);

-- An administrator

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89b0-000000000004", "role": "authenticated"}';

select results_eq(
  $$ select count(*)::integer from public.payments $$,
  array[5],
  'an administrator reads every payment'
);

select results_eq(
  $$
    update public.payments
    set reviewed_at = now(), reviewed_by = (select auth.uid()), review_outcome = 'dismissed'
    where zeffy_payment_id = 'test-pay-nobody'
    returning 1
  $$,
  array[1],
  'an administrator closes an open flag as dismissed'
);

select throws_ok(
  $$ select 1 from public.zeffy_events $$,
  '42501', null,
  'an administrator can''t read the event store through the Data API either'
);

reset role;

-- members_with_email, as the server's service role

set local role service_role;

select results_eq(
  $$ select id::text from public.members_with_email('  TEST.Payments.Ada@Example.com ') $$,
  array['00000000-0000-4000-89b0-000000000001'],
  'members_with_email finds the member whatever the case, around spaces'
);

select is_empty(
  $$ select 1 from public.members_with_email('test.payments.%@example.com') $$,
  'members_with_email takes the address literally: % and _ are no wildcards'
);

-- members_with_former_email (op-0vy.58), as the server's service role: the members who signed in
-- with an address before and don't now, from the record the address change trigger writes. Fay
-- changes hers; Gus changes his, then changes back.

reset role;

insert into auth.users (id, email)
values
  ('00000000-0000-4000-89b0-000000000009', 'test.payments.fay@example.com'),
  ('00000000-0000-4000-89b0-000000000010', 'test.payments.gus@example.com'),
  ('00000000-0000-4000-89b0-000000000011', 'test.payments.hal@example.com');

update public.profiles set expires_at = '2027-05-01 12:00+00'
where id = '00000000-0000-4000-89b0-000000000009';

update auth.users set email = 'test.payments.fay.new@example.com'
where id = '00000000-0000-4000-89b0-000000000009';
update auth.users set email = 'test.payments.gus.new@example.com'
where id = '00000000-0000-4000-89b0-000000000010';
update auth.users set email = 'test.payments.gus@example.com'
where id = '00000000-0000-4000-89b0-000000000010';

set local role service_role;

select results_eq(
  $$
    select id::text, expires_at, email
    from public.members_with_former_email('  TEST.Payments.Fay@Example.com ')
  $$,
  $$
    values (
      '00000000-0000-4000-89b0-000000000009', '2027-05-01 12:00+00'::timestamptz,
      'test.payments.fay.new@example.com'
    )
  $$,
  'members_with_former_email finds the member who signed in with the address before, whatever '
    || 'the case and around spaces, with their expiry and the address they sign in with now'
);

select is_empty(
  $$ select 1 from public.members_with_former_email('test.payments.fay.new@example.com') $$,
  'it doesn''t list a member for the address they sign in with now'
);

select is_empty(
  $$ select 1 from public.members_with_former_email('test.payments.gus@example.com') $$,
  'nor one who changed back to the address: they sign in with it, so members_with_email finds them'
);

select results_eq(
  $$ select id::text from public.members_with_former_email('test.payments.gus.new@example.com') $$,
  array['00000000-0000-4000-89b0-000000000010'],
  'the address a member changed back from is one they signed in with before'
);

select is_empty(
  $$ select 1 from public.members_with_former_email('test.payments.%@example.com') $$,
  'members_with_former_email takes the address literally: % and _ are no wildcards'
);

-- Hal takes Fay's old address for a while, then changes it too.
reset role;

update auth.users set email = 'test.payments.fay@example.com'
where id = '00000000-0000-4000-89b0-000000000011';
update auth.users set email = 'test.payments.hal.new@example.com'
where id = '00000000-0000-4000-89b0-000000000011';

set local role service_role;

select results_eq(
  $$ select id::text from public.members_with_former_email('test.payments.fay@example.com') $$,
  array['00000000-0000-4000-89b0-000000000009', '00000000-0000-4000-89b0-000000000011'],
  'it lists every member who signed in with the address before, by id'
);

select is_empty(
  $$ select 1 from public.members_with_former_email('  test.payments.gus@example.com ') $$,
  'a member who changed back to the address isn''t listed for it around spaces either'
);

-- Ivy's account has her address in capitals (written here directly: Supabase Auth itself stores
-- addresses lowercased). She changes it, then changes back to it, in capitals again.
reset role;

insert into auth.users (id, email)
values ('00000000-0000-4000-89b0-000000000012', 'Test.Payments.Ivy@Example.com');
update auth.users set email = 'test.payments.ivy.new@example.com'
where id = '00000000-0000-4000-89b0-000000000012';

set local role service_role;

select results_eq(
  $$ select id::text from public.members_with_former_email('test.payments.ivy@example.com') $$,
  array['00000000-0000-4000-89b0-000000000012'],
  'members_with_former_email finds a former address recorded in capitals'
);

reset role;

update auth.users set email = 'Test.Payments.Ivy@Example.com'
where id = '00000000-0000-4000-89b0-000000000012';

set local role service_role;

select is_empty(
  $$ select 1 from public.members_with_former_email('test.payments.ivy@example.com') $$,
  'nor one who changed back to the address in other capitals: they sign in with it'
);

-- apply_zeffy_payment: Cleo's first payment

select results_eq(
  $$
    select outcome, first_membership, welcome_due, expires_at
    from public.apply_zeffy_payment(
      'test-pay-cleo-1', '00000000-0000-4000-89b0-000000000006', null, '2027-02-10 18:30+00',
      'individual', true, 3000, 'usd', '2026-02-10 18:30+00', '  Cleo ', 'Marsh',
      '{"id": "test-pay-cleo-1"}'
    )
  $$,
  $$ values ('applied', true, true, '2027-02-10 18:30+00'::timestamptz) $$,
  'a first payment is applied, starts a first membership and makes the welcome email due'
);

-- One run at a time for each payment: applying takes the payment's lock and holds it until the
-- transaction ends (payments_race_test.sql shows the races it stops). Nothing before took this
-- payment's lock.
select ok(
  exists (
    select 1
    from pg_locks
    where locktype = 'advisory'
      and pid = pg_backend_pid()
      and granted
      and objsubid = 1
      and (classid::bigint << 32) | objid::bigint
        = hashtextextended('public.payments test-pay-cleo-1', 0)
  ),
  'applying a payment takes the payment''s lock until the transaction ends'
);

select results_eq(
  $$
    select level::text, expires_at, status::text, auto_renew, joined_at, first_name, last_name
    from public.profiles
    where id = '00000000-0000-4000-89b0-000000000006'
  $$,
  $$
    values (
      'individual', '2027-02-10 18:30+00'::timestamptz,
      private.membership_status_at('2027-02-10 18:30+00', now())::text, true,
      '2026-02-10 18:30+00'::timestamptz, 'Cleo', 'Marsh'
    )
  $$,
  'it sets the level, the expiry, the status by the daily job''s rule, auto-renew, the join date '
    || 'and the names'
);

select results_eq(
  $$
    select profile_id::text, kind::text, amount_cents, level::text, period_end, welcome_due,
      zeffy_details
    from public.payments
    where zeffy_payment_id = 'test-pay-cleo-1'
  $$,
  $$
    values (
      '00000000-0000-4000-89b0-000000000006', 'zeffy', 3000, 'individual',
      '2027-02-10 18:30+00'::timestamptz, true, '{"id": "test-pay-cleo-1"}'::jsonb
    )
  $$,
  'and records the payment with the period it gave'
);

select results_eq(
  $$
    select outcome, expires_at
    from public.apply_zeffy_payment(
      'test-pay-cleo-1', '00000000-0000-4000-89b0-000000000006', '2027-02-10 18:30+00',
      '2028-02-10 18:30+00', 'individual', true, 3000, 'usd', '2026-02-10 18:30+00', 'Cleo',
      'Marsh', '{"id": "test-pay-cleo-1", "again": true}'
    )
  $$,
  $$ values ('already_applied', '2027-02-10 18:30+00'::timestamptz) $$,
  'the same payment again changes nothing: a retry or the reconciliation can''t add a year'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-cleo-2', '00000000-0000-4000-89b0-000000000006', '2026-12-31 18:30+00',
      '2028-02-10 18:30+00', 'artist', false, 5000, 'usd', '2027-01-20 18:30+00', null, null,
      '{"id": "test-pay-cleo-2"}'
    )
  $$,
  array['stale'],
  'a payment worked out from an expiry that has changed since is stale'
);

select is_empty(
  $$ select 1 from public.payments where zeffy_payment_id = 'test-pay-cleo-2' $$,
  'and nothing is recorded for it'
);

select results_eq(
  $$
    select outcome, first_membership, welcome_due
    from public.apply_zeffy_payment(
      'test-pay-cleo-2', '00000000-0000-4000-89b0-000000000006', '2027-02-10 18:30+00',
      '2028-02-10 18:30+00', 'artist', false, 5000, 'usd', '2027-01-20 18:30+00', 'Other', 'Name',
      '{"id": "test-pay-cleo-2"}'
    )
  $$,
  $$ values ('applied', false, false) $$,
  'an early renewal is applied, with no welcome email'
);

select results_eq(
  $$
    select level::text, expires_at, auto_renew, joined_at, first_name, last_name
    from public.profiles
    where id = '00000000-0000-4000-89b0-000000000006'
  $$,
  $$
    values (
      'artist', '2028-02-10 18:30+00'::timestamptz, false, '2026-02-10 18:30+00'::timestamptz,
      'Cleo', 'Marsh'
    )
  $$,
  'the renewal moves the expiry and follows the latest payment''s level and auto-renew; the join '
    || 'date and the names stay'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-cleo-0', '00000000-0000-4000-89b0-000000000006', '2028-02-10 18:30+00',
      '2029-02-10 18:30+00', 'sponsor', true, 50000, 'usd', '2025-12-01 18:30+00', null, null,
      '{"id": "test-pay-cleo-0"}'
    )
  $$,
  array['applied'],
  'an older payment found late still adds its year'
);

select results_eq(
  $$
    select level::text, expires_at, auto_renew, joined_at
    from public.profiles
    where id = '00000000-0000-4000-89b0-000000000006'
  $$,
  $$
    values (
      'artist', '2029-02-10 18:30+00'::timestamptz, false, '2025-12-01 18:30+00'::timestamptz
    )
  $$,
  'but leaves the level and auto-renew to the latest payment, and moves the join date back'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-cleo-2', '00000000-0000-4000-89b0-000000000006', '2029-02-10 18:30+00',
      '2030-02-10 18:30+00', 'artist', true, 5000, 'usd', '2027-01-20 18:30+00', null, null,
      '{"id": "test-pay-cleo-2"}'
    )
  $$,
  array['already_applied'],
  'the latest payment seen again'
);

select results_eq(
  $$
    select expires_at, auto_renew
    from public.profiles
    where id = '00000000-0000-4000-89b0-000000000006'
  $$,
  $$ values ('2029-02-10 18:30+00'::timestamptz, true) $$,
  'keeps the expiry but takes its auto-renew as Zeffy has it now'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-ada-4', '00000000-0000-4000-89b0-000000000001', null, '2028-03-14 15:00+00',
      'artist', false, 5000, 'usd', '2027-03-01 15:00+00', 'Someone', 'Else', '{}'
    )
  $$,
  array['stale'],
  'a payment worked out as if a member had no expiry is stale for one who has'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-ada-4', '00000000-0000-4000-89b0-000000000001', '2027-03-14 15:00+00',
      '2028-03-14 15:00+00', 'artist', false, 5000, 'usd', '2027-03-01 15:00+00', 'Someone',
      'Else', '{}'
    )
  $$,
  array['applied'],
  'Ada''s renewal'
);

select results_eq(
  $$
    select first_name, last_name, expires_at
    from public.profiles
    where id = '00000000-0000-4000-89b0-000000000001'
  $$,
  $$ values ('Ada', 'Lovell', '2028-03-14 15:00+00'::timestamptz) $$,
  'never replaces a member''s own names with a buyer''s'
);

select throws_ok(
  $$
    select * from public.apply_zeffy_payment(
      'test-pay-ghost', '00000000-0000-4000-89b0-0000000000ff', null, '2027-05-01 15:00+00',
      'artist', false, 5000, 'usd', '2026-05-01 15:00+00', null, null, '{}'
    )
  $$,
  'P0002', null,
  'a payment for a profile that doesn''t exist raises no_data_found'
);

-- The status follows the new expiry by the daily job's rule (Dee's payments)

-- Each check reads the profile in a statement of its own: a statement doesn't see what a function
-- it calls has written.
select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-dee-1', '00000000-0000-4000-89b0-000000000007', null, now() - interval '1 day',
      'individual', false, 3000, 'usd', now() - interval '366 days', null, null, '{}'
    )
  $$,
  array['applied'],
  'a payment whose year is already over (found very late)'
);

select is(
  (select status::text from public.profiles where id = '00000000-0000-4000-89b0-000000000007'),
  'lapsed',
  'leaves the member lapsed'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-dee-2', '00000000-0000-4000-89b0-000000000007',
      (select expires_at from public.profiles where id = '00000000-0000-4000-89b0-000000000007'),
      now() + interval '10 days', 'individual', false, 3000, 'usd', now() - interval '355 days',
      null, null, '{}'
    )
  $$,
  array['applied'],
  'one that ends within 30 days'
);

select is(
  (select status::text from public.profiles where id = '00000000-0000-4000-89b0-000000000007'),
  'expiring',
  'makes the member expiring'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-dee-3', '00000000-0000-4000-89b0-000000000007',
      (select expires_at from public.profiles where id = '00000000-0000-4000-89b0-000000000007'),
      now() + interval '375 days', 'individual', false, 3000, 'usd', now(), null, null, '{}'
    )
  $$,
  array['applied'],
  'and one that ends later'
);

select is(
  (select status::text from public.profiles where id = '00000000-0000-4000-89b0-000000000007'),
  'active',
  'makes the member active'
);

-- flag_zeffy_payment

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-dee-flag', 'unmapped_rate', '00000000-0000-4000-89b0-000000000007', null, 3000,
      'usd', now(), '{"rate": "unknown"}'
    )
  $$,
  array['flagged'],
  'a payment with an unmapped rate is recorded and flagged'
);

-- Flagging takes the payment's lock too (apply_zeffy_payment never got this payment).
select ok(
  exists (
    select 1
    from pg_locks
    where locktype = 'advisory'
      and pid = pg_backend_pid()
      and granted
      and objsubid = 1
      and (classid::bigint << 32) | objid::bigint
        = hashtextextended('public.payments test-pay-dee-flag', 0)
  ),
  'flagging a payment takes the payment''s lock until the transaction ends'
);

select results_eq(
  $$
    select profile_id::text, level, period_end, review_reason::text, reviewed_at
    from public.payments
    where zeffy_payment_id = 'test-pay-dee-flag'
  $$,
  $$
    values (
      '00000000-0000-4000-89b0-000000000007', null::public.membership_level,
      null::timestamptz, 'unmapped_rate', null::timestamptz
    )
  $$,
  'without a period, on the review list'
);

select is(
  (select expires_at from public.profiles where id = '00000000-0000-4000-89b0-000000000007'),
  (select period_end from public.payments where zeffy_payment_id = 'test-pay-dee-3'),
  'and the membership doesn''t change'
);

update public.payments
set reviewed_at = now(), reviewed_by = '00000000-0000-4000-89b0-000000000004',
  review_outcome = 'dismissed'
where zeffy_payment_id = 'test-pay-dee-flag';

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-dee-flag', 'unmapped_rate', '00000000-0000-4000-89b0-000000000007', null, 3000,
      'usd', now(), '{"rate": "unknown", "seen": 2}'
    )
  $$,
  array['already_flagged'],
  'the same payment seen again with the same problem'
);

select results_eq(
  $$
    select review_outcome::text, zeffy_details
    from public.payments
    where zeffy_payment_id = 'test-pay-dee-flag'
  $$,
  $$ values ('dismissed', '{"rate": "unknown", "seen": 2}'::jsonb) $$,
  'keeps its closed flag: it doesn''t come back to the list'
);

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-dee-flag', 'refunded', '00000000-0000-4000-89b0-000000000007', null, 3000, 'usd',
      now(), '{"refund_status": "full"}'
    )
  $$,
  array['flagged'],
  'a new problem on it'
);

select results_eq(
  $$
    select review_reason::text, reviewed_at, reviewed_by, review_outcome
    from public.payments
    where zeffy_payment_id = 'test-pay-dee-flag'
  $$,
  $$
    values (
      'refunded', null::timestamptz, null::uuid, null::public.payment_review_outcome
    )
  $$,
  'opens a new flag in place of the closed one'
);

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-cleo-1', 'unmapped_rate', '00000000-0000-4000-89b0-000000000006', null, 3000,
      'usd', '2026-02-10 18:30+00', '{}'
    )
  $$,
  array['already_applied'],
  'a payment applied before isn''t flagged unmapped later (its mapping removed since)'
);

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-cleo-1', 'refunded', null, null, 3000, 'usd', '2026-02-10 18:30+00',
      '{"refund_status": "full"}'
    )
  $$,
  array['flagged'],
  'but is flagged when it''s refunded'
);

select results_eq(
  $$
    select profile_id::text, level::text, period_end, review_reason::text
    from public.payments
    where zeffy_payment_id = 'test-pay-cleo-1'
  $$,
  $$
    values (
      '00000000-0000-4000-89b0-000000000006', 'individual', '2027-02-10 18:30+00'::timestamptz,
      'refunded'
    )
  $$,
  'keeping its member, level and period: access isn''t removed'
);

-- A flagged payment applied after its rate is mapped

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-ada-5', 'unmapped_rate', '00000000-0000-4000-89b0-000000000001', null, 5000,
      'usd', '2028-03-01 15:00+00', '{}'
    )
  $$,
  array['flagged'],
  'Ada''s renewal on a rate that isn''t mapped yet'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-ada-5', '00000000-0000-4000-89b0-000000000001', '2028-03-14 15:00+00',
      '2029-03-14 15:00+00', 'artist', false, 5000, 'usd', '2028-03-01 15:00+00', null, null, '{}',
      '00000000-0000-4000-89b0-000000000004'
    )
  $$,
  array['applied'],
  'is applied once the rate is mapped'
);

select results_eq(
  $$
    select level::text, period_end, review_outcome::text, reviewed_by::text,
      reviewed_at is not null
    from public.payments
    where zeffy_payment_id = 'test-pay-ada-5'
  $$,
  $$
    values (
      'artist', '2029-03-14 15:00+00'::timestamptz, 'reprocessed',
      '00000000-0000-4000-89b0-000000000004', true
    )
  $$,
  'and its flag is closed as reprocessed, by the administrator who did it'
);

-- A payment seen again leaves auto-renew to the member's latest payment (Cleo's), and never
-- touches another member

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-cleo-1', '00000000-0000-4000-89b0-000000000006', null, '2027-02-10 18:30+00',
      'individual', false, 3000, 'usd', '2026-02-10 18:30+00', null, null, '{}'
    )
  $$,
  array['already_applied'],
  'an earlier payment seen again, its subscription stopped'
);

select is(
  (select auto_renew from public.profiles where id = '00000000-0000-4000-89b0-000000000006'),
  true,
  'doesn''t change auto-renew: the latest payment decides it'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-cleo-2', '00000000-0000-4000-89b0-000000000002', null, '2028-01-20 18:30+00',
      'artist', true, 5000, 'usd', '2027-01-20 18:30+00', null, null, '{}'
    )
  $$,
  array['already_applied'],
  'a payment seen again for a member other than the one it was applied to'
);

select results_eq(
  $$
    select expires_at, auto_renew
    from public.profiles
    where id = '00000000-0000-4000-89b0-000000000002'
  $$,
  $$ values (null::timestamptz, false) $$,
  'changes nothing for that member'
);

-- Which flags applying a payment closes, and which payments count as the latest (Eve's)

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-eve-2', 'unmapped_rate', '00000000-0000-4000-89b0-000000000008', null, 5000,
      'usd', '2026-09-01 15:00+00', '{}'
    )
  $$,
  array['flagged'],
  'Eve''s payment on a rate that isn''t mapped, never applied'
);

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-pay-eve-1', 'refunded', '00000000-0000-4000-89b0-000000000008', null, 3000, 'usd',
      '2026-08-01 15:00+00', '{"refund_status": "full"}'
    )
  $$,
  array['flagged'],
  'an earlier one of hers, found refunded before it was applied'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-pay-eve-1', '00000000-0000-4000-89b0-000000000008', null, '2027-08-01 15:00+00',
      'individual', true, 3000, 'usd', '2026-08-01 15:00+00', null, null, '{}'
    )
  $$,
  array['applied'],
  'then applied from an older copy that says it succeeded'
);

select results_eq(
  $$
    select review_reason::text, reviewed_at
    from public.payments
    where zeffy_payment_id = 'test-pay-eve-1'
  $$,
  $$ values ('refunded', null::timestamptz) $$,
  'keeps its refund flag open for a person: applying closes only an unmapped_rate or unmatched '
    || 'flag'
);

select results_eq(
  $$
    select level::text, auto_renew
    from public.profiles
    where id = '00000000-0000-4000-89b0-000000000008'
  $$,
  $$ values ('individual', true) $$,
  'and sets her level and auto-renew: a later payment that was never applied isn''t the latest'
);

-- claim_zeffy_events

insert into public.zeffy_events (id, type, payload, received_at, processed_at, attempts, lease_until)
values
  ('test-event-done', 'payment.completed', '{}', now() - interval '5 minutes', now(), 1, null),
  ('test-event-held', 'payment.completed', '{}', now() - interval '4 minutes', null, 1,
    now() + interval '1 minute'),
  ('test-event-given-up', 'payment.updated', '{}', now() - interval '3 minutes', null, 5, null),
  ('test-event-retry', 'payment.updated', '{"n": 1}', now() - interval '2 minutes', null, 2,
    now() - interval '1 second');
update public.zeffy_events set received_at = now() - interval '1 minute' where id = 'test-event-1';

-- The check sorts what it gets back: an UPDATE returns its rows in the order it found them, which
-- on a database that has seen many test runs isn't the order they were added in.
select results_eq(
  $$ select id, attempts from public.claim_zeffy_events(10, 60, 5) order by id $$,
  $$ values ('test-event-1', 1), ('test-event-retry', 3) $$,
  'claim_zeffy_events takes the pending events, skipping processed, held and given-up ones, and '
    || 'counts the attempt'
);

select is_empty(
  $$ select 1 from public.claim_zeffy_events(10, 60, 5) $$,
  'a second run finds them held'
);

select results_eq(
  $$
    select count(*)::integer
    from public.zeffy_events
    where id in ('test-event-retry', 'test-event-1') and lease_until > now() + interval '50 seconds'
  $$,
  array[2],
  'for the lease asked for'
);

select * from finish();
rollback;
