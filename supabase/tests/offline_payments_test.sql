-- Check and cash payments recorded on the members screen (backlog A-1, decision 0007):
-- supabase/migrations/20261130073500_offline_payments.sql. record_offline_payment and
-- record_offline_payment_in_zeffy are for server code with the service role only; then what they
-- do, and apply_zeffy_payment's step that links a payment recorded by hand in Zeffy to a check or
-- cash payment that isn't in Zeffy yet, whether it went to the review list first or not
-- (20261201000546_link_flagged_manual_payment.sql). payments_test.sql covers who reads payments
-- (the new columns are read like the rest), payments_race_test.sql the website and the webhook
-- storing the same Zeffy payment at once.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-89d0- (the other test files use 8900- to 89c0-, the fixtures 8100- to 8300-).
begin;
select plan(77);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-89d0-000000000001', 'test.offline.ada@example.com'),
  ('00000000-0000-4000-89d0-000000000002', 'test.offline.ben@example.com'),
  ('00000000-0000-4000-89d0-000000000003', 'test.offline.cleo@example.com'),
  ('00000000-0000-4000-89d0-000000000004', 'test.offline.dee@example.com'),
  ('00000000-0000-4000-89d0-000000000005', 'test.offline.manager@example.com');

-- Ada: a member since 2025 whose membership renews by itself. Ben has never paid. Cleo and Dee:
-- members at the Individual level.
update public.profiles
set first_name = 'Ada', last_name = 'Lovell', level = 'artist', expires_at = '2027-03-14 15:00+00',
  joined_at = '2025-03-14 15:00+00', auto_renew = true
where id = '00000000-0000-4000-89d0-000000000001';

update public.profiles
set level = 'individual', expires_at = '2027-01-10 18:00+00', joined_at = '2026-01-10 18:00+00'
where id = '00000000-0000-4000-89d0-000000000003';

update public.profiles
set level = 'individual', expires_at = '2027-02-01 18:00+00', joined_at = '2026-02-01 18:00+00'
where id = '00000000-0000-4000-89d0-000000000004';

insert into public.user_roles (profile_id, role)
values ('00000000-0000-4000-89d0-000000000005', 'membership_manager');

-- Who can call the functions

select is(
  array[
    has_function_privilege('anon', 'public.record_offline_payment(uuid, uuid, '
      || 'public.payment_kind, public.membership_level, integer, timestamptz, timestamptz, '
      || 'timestamptz, uuid)', 'execute'),
    has_function_privilege('authenticated', 'public.record_offline_payment(uuid, uuid, '
      || 'public.payment_kind, public.membership_level, integer, timestamptz, timestamptz, '
      || 'timestamptz, uuid)', 'execute'),
    has_function_privilege('service_role', 'public.record_offline_payment(uuid, uuid, '
      || 'public.payment_kind, public.membership_level, integer, timestamptz, timestamptz, '
      || 'timestamptz, uuid)', 'execute')
  ],
  array[false, false, true],
  'only the service role can call record_offline_payment'
);

select is(
  array[
    has_function_privilege('anon', 'public.record_offline_payment_in_zeffy(uuid, text, jsonb)',
      'execute'),
    has_function_privilege('authenticated',
      'public.record_offline_payment_in_zeffy(uuid, text, jsonb)', 'execute'),
    has_function_privilege('service_role',
      'public.record_offline_payment_in_zeffy(uuid, text, jsonb)', 'execute')
  ],
  array[false, false, true],
  'only the service role can call record_offline_payment_in_zeffy'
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
  'apply_zeffy_payment, replaced, is still for the service role only'
);

select is(
  (
    select array_agg(p.prosecdef order by p.proname)
    from pg_proc as p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'apply_zeffy_payment', 'record_offline_payment', 'record_offline_payment_in_zeffy'
      )
  ),
  array[false, false, false],
  'all three run with the caller''s rights (SECURITY INVOKER)'
);

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89d0-000000000001", "role": "authenticated"}';

select throws_ok(
  $$
    select * from public.record_offline_payment(
      gen_random_uuid(), '00000000-0000-4000-89d0-000000000001', 'cash', 'sponsor', 1, now(),
      '2027-03-14 15:00+00', '2036-03-14 15:00+00', '00000000-0000-4000-89d0-000000000001'
    )
  $$,
  '42501', null,
  'a member can''t record a payment for themselves through the Data API'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89d0-000000000005", "role": "authenticated"}';

select throws_ok(
  $$
    select * from public.record_offline_payment(
      gen_random_uuid(), '00000000-0000-4000-89d0-000000000002', 'check', 'individual', 3000,
      now(), null, '2027-11-30 18:00+00', '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  '42501', null,
  'nor can a membership manager: the members screen records payments on the server, after its '
    || 'role check'
);

reset role;

-- What a payment can hold now

select throws_ok(
  $$
    insert into public.payments (kind, amount_cents, paid_at, in_zeffy, zeffy_error)
    values ('check', 3000, now(), false, '')
  $$,
  '23514', null,
  'a reason why a payment isn''t in Zeffy isn''t empty'
);

select throws_ok(
  $$
    insert into public.payments (kind, amount_cents, paid_at, in_zeffy, zeffy_error)
    values ('check', 3000, now(), false, repeat('x', 201))
  $$,
  '23514', null,
  'and is at most 200 characters'
);

insert into public.payments (kind, amount_cents, paid_at, in_zeffy, request_id)
values ('check', 3000, '2026-11-01 18:00+00', false, '00000000-0000-4000-89d0-0000000000f1');

select throws_ok(
  $$
    insert into public.payments (kind, amount_cents, paid_at, in_zeffy, request_id)
    values ('cash', 3000, now(), false, '00000000-0000-4000-89d0-0000000000f1')
  $$,
  '23505', null,
  'one form records one payment'
);

-- record_offline_payment, as the server's service role

set local role service_role;

select throws_ok(
  $$
    select * from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e0', '00000000-0000-4000-89d0-000000000001', 'zeffy',
      'artist', 5000, '2026-11-20 18:00+00', '2027-03-14 15:00+00', '2028-03-14 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  '22023', null,
  'record_offline_payment records checks and cash only'
);

select throws_ok(
  $$
    select * from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e0', '00000000-0000-4000-89d0-0000000000ff', 'check',
      'artist', 5000, '2026-11-20 18:00+00', null, '2027-11-20 18:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  'P0002', null,
  'and needs the member''s profile'
);

select results_eq(
  $$
    select outcome, expires_at
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e1', '00000000-0000-4000-89d0-000000000001', 'check',
      'sponsor', 50000, '2026-11-20 18:00+00', '2027-03-14 15:00+00', '2028-03-14 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  $$ values ('recorded', '2028-03-14 15:00+00'::timestamptz) $$,
  'a check is recorded, and the membership runs until the new expiry'
);

select results_eq(
  $$
    select kind::text, amount_cents, currency, paid_at, level::text, period_end, in_zeffy,
      zeffy_payment_id, zeffy_error, recorded_by::text, welcome_due
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e1'
  $$,
  $$
    values (
      'check', 50000, 'usd', '2026-11-20 18:00+00'::timestamptz, 'sponsor',
      '2028-03-14 15:00+00'::timestamptz, false, null::text, null::text,
      '00000000-0000-4000-89d0-000000000005', false
    )
  $$,
  'the payment is recorded with the period it gave and who recorded it, not in Zeffy yet, with '
    || 'no welcome email due'
);

select results_eq(
  $$
    select level::text, expires_at, status::text, auto_renew, joined_at, first_name, last_name
    from public.profiles
    where id = '00000000-0000-4000-89d0-000000000001'
  $$,
  $$
    values (
      'sponsor', '2028-03-14 15:00+00'::timestamptz,
      private.membership_status_at('2028-03-14 15:00+00', now())::text, true,
      '2025-03-14 15:00+00'::timestamptz, 'Ada', 'Lovell'
    )
  $$,
  'the level follows the latest payment, the expiry and the status follow the payment, and '
    || 'auto-renew, the join date and the names stay'
);

select results_eq(
  $$
    select outcome, payment_id, expires_at
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e1', '00000000-0000-4000-89d0-000000000001', 'check',
      'sponsor', 50000, '2026-11-20 18:00+00', '2028-03-14 15:00+00', '2029-03-14 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  $$
    select 'already_recorded'::text, id, '2028-03-14 15:00+00'::timestamptz
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e1'
  $$,
  'the same form sent again answers with the payment it recorded'
);

select results_eq(
  $$
    select count(*)::integer, max(p.expires_at)
    from public.payments as pay
    join public.profiles as p on p.id = pay.profile_id
    where pay.profile_id = '00000000-0000-4000-89d0-000000000001'
  $$,
  $$ values (1, '2028-03-14 15:00+00'::timestamptz) $$,
  'and records nothing more: one payment, one year'
);

select results_eq(
  $$
    select outcome, payment_id, expires_at
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e2', '00000000-0000-4000-89d0-000000000001', 'cash',
      'sponsor', 50000, '2026-11-21 18:00+00', '2027-03-14 15:00+00', '2028-03-14 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  $$ values ('stale', null::uuid, '2028-03-14 15:00+00'::timestamptz) $$,
  'a payment worked out from an expiry that has changed since is stale, with the expiry now'
);

select is_empty(
  $$ select 1 from public.payments where request_id = '00000000-0000-4000-89d0-0000000000e2' $$,
  'and isn''t recorded'
);

select results_eq(
  $$
    select outcome, expires_at
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e3', '00000000-0000-4000-89d0-000000000001', 'cash',
      'individual', 3000, '2025-01-05 18:00+00', '2028-03-14 15:00+00', '2029-03-14 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  $$ values ('recorded', '2029-03-14 15:00+00'::timestamptz) $$,
  'a cash payment made before the latest one is recorded too'
);

select results_eq(
  $$
    select level::text, joined_at
    from public.profiles
    where id = '00000000-0000-4000-89d0-000000000001'
  $$,
  $$ values ('sponsor', '2025-01-05 18:00+00'::timestamptz) $$,
  'the level stays the latest payment''s, and the join date moves back to the earliest'
);

select results_eq(
  $$
    select outcome, expires_at
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e4', '00000000-0000-4000-89d0-000000000002', 'cash',
      'individual', 3000, '2026-11-25 18:00+00', null, '2027-11-25 18:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  $$ values ('recorded', '2027-11-25 18:00+00'::timestamptz) $$,
  'a first payment from someone who never paid is recorded'
);

select results_eq(
  $$
    select p.level::text, p.expires_at, p.joined_at, p.auto_renew, p.first_name, pay.welcome_due
    from public.profiles as p
    join public.payments as pay on pay.profile_id = p.id
    where p.id = '00000000-0000-4000-89d0-000000000002'
  $$,
  $$
    values (
      'individual', '2027-11-25 18:00+00'::timestamptz, '2026-11-25 18:00+00'::timestamptz, false,
      null::text, false
    )
  $$,
  'it starts their membership, with no welcome email: they have an account already'
);

-- record_offline_payment_in_zeffy

update public.payments
set zeffy_error = 'unconfirmed'
where request_id = '00000000-0000-4000-89d0-0000000000e1';

select is(
  public.record_offline_payment_in_zeffy(
    (select id from public.payments where request_id = '00000000-0000-4000-89d0-0000000000e1'),
    'test-offline-zeffy-1', '{"id": "test-offline-zeffy-1", "type": "manual"}'
  ),
  'recorded',
  'the website stores the id Zeffy gave the check'
);

-- Nothing before took this payment's lock: storing the id takes it, as apply_zeffy_payment does,
-- so the webhook's run for the same payment waits (payments_race_test.sql).
select ok(
  exists (
    select 1
    from pg_locks
    where locktype = 'advisory'
      and pid = pg_backend_pid()
      and granted
      and objsubid = 1
      and (classid::bigint << 32) | objid::bigint
        = hashtextextended('public.payments test-offline-zeffy-1', 0)
  ),
  'storing it takes the Zeffy payment''s lock until the transaction ends'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy, zeffy_error, zeffy_details
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e1'
  $$,
  $$
    values (
      'test-offline-zeffy-1', true, null::text,
      '{"id": "test-offline-zeffy-1", "type": "manual"}'::jsonb
    )
  $$,
  'the check is in Zeffy, with Zeffy''s id and details, and no reason left'
);

select is(
  public.record_offline_payment_in_zeffy(
    (select id from public.payments where request_id = '00000000-0000-4000-89d0-0000000000e1'),
    'test-offline-zeffy-1', '{"id": "test-offline-zeffy-1", "type": "manual"}'
  ),
  'already_recorded',
  'storing the same id again changes nothing'
);

select is(
  public.record_offline_payment_in_zeffy(
    (select id from public.payments where request_id = '00000000-0000-4000-89d0-0000000000e4'),
    'test-offline-zeffy-1', '{"id": "test-offline-zeffy-1", "type": "manual"}'
  ),
  'conflict',
  'another payment with the same Zeffy id is a conflict'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy, zeffy_error
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e4'
  $$,
  $$ values (null::text, true, 'conflict') $$,
  'flagged for a person, and counted as in Zeffy, so the daily job doesn''t write it again'
);

select is(
  public.record_offline_payment_in_zeffy(
    (select id from public.payments where request_id = '00000000-0000-4000-89d0-0000000000e1'),
    'test-offline-zeffy-2', '{"id": "test-offline-zeffy-2", "type": "manual"}'
  ),
  'conflict',
  'a second Zeffy id for a payment that has one is a conflict too'
);

select results_eq(
  $$
    select zeffy_payment_id, zeffy_error
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e1'
  $$,
  $$ values ('test-offline-zeffy-1', 'conflict') $$,
  'and the payment keeps its first id'
);

reset role;

insert into public.payments (zeffy_payment_id, kind, amount_cents, paid_at)
values ('test-offline-zeffy-online', 'zeffy', 3000, '2026-11-01 18:00+00');

set local role service_role;

select throws_ok(
  $$
    select public.record_offline_payment_in_zeffy(
      (select id from public.payments where zeffy_payment_id = 'test-offline-zeffy-online'),
      'test-offline-zeffy-3', '{}'
    )
  $$,
  'P0002', null,
  'record_offline_payment_in_zeffy stores ids for check and cash payments only'
);

select throws_ok(
  $$
    select public.record_offline_payment_in_zeffy(
      '00000000-0000-4000-89d0-0000000000ff', 'test-offline-zeffy-4', '{}'
    )
  $$,
  'P0002', null,
  'and needs the payment'
);

-- apply_zeffy_payment: a payment recorded by hand in Zeffy is the member's check or cash payment
-- that isn't in Zeffy yet (the website's own write, or a person's after Zeffy refused it)

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e5', '00000000-0000-4000-89d0-000000000003', 'check',
      'individual', 3000, '2026-11-26 18:00+00', '2027-01-10 18:00+00', '2028-01-10 18:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'Cleo''s check is recorded'
);

select results_eq(
  $$
    select outcome, payment_id, expires_at, first_membership, welcome_due
    from public.apply_zeffy_payment(
      'test-offline-zeffy-cleo', '00000000-0000-4000-89d0-000000000003', '2028-01-10 18:00+00',
      '2029-01-10 18:00+00', 'individual', false, 3000, 'usd', '2026-11-26 18:00+00', 'Cleo',
      'Marsh', '{"id": "test-offline-zeffy-cleo", "type": "manual"}'
    )
  $$,
  $$
    select 'already_applied'::text, id, '2028-01-10 18:00+00'::timestamptz, false, false
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e5'
  $$,
  'a payment recorded by hand in Zeffy, for a member with a check at the same level not in Zeffy '
    || 'yet, is that check: applied already'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy, zeffy_error, zeffy_details
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e5'
  $$,
  $$
    values (
      'test-offline-zeffy-cleo', true, null::text,
      '{"id": "test-offline-zeffy-cleo", "type": "manual"}'::jsonb
    )
  $$,
  'the check gets the Zeffy id and details, and is in Zeffy'
);

select results_eq(
  $$
    select count(*)::integer, max(p.expires_at)
    from public.payments as pay
    join public.profiles as p on p.id = pay.profile_id
    where pay.profile_id = '00000000-0000-4000-89d0-000000000003'
  $$,
  $$ values (1, '2028-01-10 18:00+00'::timestamptz) $$,
  'and the year isn''t added again: one payment, one year'
);

select results_eq(
  $$
    select outcome, payment_id
    from public.apply_zeffy_payment(
      'test-offline-zeffy-cleo', '00000000-0000-4000-89d0-000000000003', '2028-01-10 18:00+00',
      '2029-01-10 18:00+00', 'individual', false, 3000, 'usd', '2026-11-26 18:00+00', 'Cleo',
      'Marsh', '{"id": "test-offline-zeffy-cleo", "type": "manual"}'
    )
  $$,
  $$
    select 'already_applied'::text, id
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e5'
  $$,
  'the same Zeffy payment again (payment.completed after payment.created) finds it applied'
);

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e6', '00000000-0000-4000-89d0-000000000003', 'cash',
      'individual', 3000, '2026-11-27 18:00+00', '2028-01-10 18:00+00', '2029-01-10 18:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'Cleo''s cash payment is recorded'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-cleo-online', '00000000-0000-4000-89d0-000000000003',
      '2029-01-10 18:00+00', '2030-01-10 18:00+00', 'individual', false, 3000, 'usd',
      '2026-11-28 18:00+00', 'Cleo', 'Marsh', '{"type": "online"}'
    )
  $$,
  array['applied'],
  'a payment made online is a payment of its own'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-cleo-band', '00000000-0000-4000-89d0-000000000003',
      '2030-01-10 18:00+00', '2031-01-10 18:00+00', 'artist', false, 5000, 'usd',
      '2026-11-28 18:00+00', 'Cleo', 'Marsh', '{"type": "manual"}'
    )
  $$,
  array['applied'],
  'so is one recorded by hand at another level'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-cleo-imported', '00000000-0000-4000-89d0-000000000003',
      '2031-01-10 18:00+00', '2032-01-10 18:00+00', 'individual', false, 3000, 'usd',
      '2026-11-28 18:00+00', 'Cleo', 'Marsh', '{"type": "imported"}'
    )
  $$,
  array['applied'],
  'and one imported into Zeffy'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-dee', '00000000-0000-4000-89d0-000000000004', '2027-02-01 18:00+00',
      '2028-02-01 18:00+00', 'individual', false, 3000, 'usd', '2026-11-28 18:00+00', 'Dee', null,
      '{"type": "manual"}'
    )
  $$,
  array['applied'],
  'and one recorded by hand for another member'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e6'
  $$,
  $$ values (null::text, false) $$,
  'none of them is Cleo''s cash payment, which still isn''t in Zeffy'
);

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000e7', '00000000-0000-4000-89d0-000000000003', 'check',
      'individual', 3000, '2026-11-15 18:00+00', '2032-01-10 18:00+00', '2033-01-10 18:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'a check Cleo paid earlier, recorded later'
);

select results_eq(
  $$
    select payment_id
    from public.apply_zeffy_payment(
      'test-offline-zeffy-cleo-2', '00000000-0000-4000-89d0-000000000003',
      '2033-01-10 18:00+00', '2034-01-10 18:00+00', 'individual', false, 3000, 'usd',
      '2026-11-15 18:00+00', 'Cleo', 'Marsh', '{"type": "manual"}'
    )
  $$,
  $$
    select id
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e7'
  $$,
  'with two waiting, a payment recorded by hand in Zeffy is the one paid first'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000e6'
  $$,
  $$ values (null::text, false) $$,
  'and the other still waits'
);

reset role;

-- auto_renew follows Zeffy payments only. Eve and Fay renew by themselves on Zeffy, and each pays
-- a check too. For Eve the website stores the id Zeffy gave the check, then Zeffy sends
-- payment.created and payment.completed for it (the usual order); for Fay the webhook comes first
-- (the link step), then payment.completed. Then Fay stops her renewal in Zeffy.
insert into auth.users (id, email)
values
  ('00000000-0000-4000-89d0-000000000006', 'test.offline.eve@example.com'),
  ('00000000-0000-4000-89d0-000000000007', 'test.offline.fay@example.com');

update public.profiles
set level = 'artist', expires_at = '2027-03-14 15:00+00', joined_at = '2026-03-14 15:00+00',
  auto_renew = true
where id in ('00000000-0000-4000-89d0-000000000006', '00000000-0000-4000-89d0-000000000007');

insert into public.payments (
  profile_id, kind, amount_cents, paid_at, level, period_end, zeffy_payment_id, zeffy_details
)
values
  ('00000000-0000-4000-89d0-000000000006', 'zeffy', 5000, '2026-03-14 15:00+00', 'artist',
    '2027-03-14 15:00+00', 'test-offline-sub-eve', '{"type": "online"}'),
  ('00000000-0000-4000-89d0-000000000007', 'zeffy', 5000, '2026-03-14 15:00+00', 'artist',
    '2027-03-14 15:00+00', 'test-offline-sub-fay', '{"type": "online"}');

set local role service_role;

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000c1', '00000000-0000-4000-89d0-000000000006', 'check',
      'artist', 5000, '2026-11-28 18:00+00', '2027-03-14 15:00+00', '2028-03-14 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'Eve''s check is recorded'
);

select is(
  public.record_offline_payment_in_zeffy(
    (select id from public.payments where request_id = '00000000-0000-4000-89d0-0000000000c1'),
    'test-offline-zeffy-eve', '{"id": "test-offline-zeffy-eve", "type": "manual"}'
  ),
  'recorded',
  'the website stores the id Zeffy gave Eve''s check'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-eve', '00000000-0000-4000-89d0-000000000006', '2028-03-14 15:00+00',
      '2029-03-14 15:00+00', 'artist', false, 5000, 'usd', '2026-11-28 18:00+00', null, null,
      '{"id": "test-offline-zeffy-eve", "type": "manual"}'
    )
  $$,
  array['already_applied'],
  'Zeffy''s payment.created for it finds it applied'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-eve', '00000000-0000-4000-89d0-000000000006', '2028-03-14 15:00+00',
      '2029-03-14 15:00+00', 'artist', false, 5000, 'usd', '2026-11-28 18:00+00', null, null,
      '{"id": "test-offline-zeffy-eve", "type": "manual"}'
    )
  $$,
  array['already_applied'],
  'and so does payment.completed'
);

select results_eq(
  $$
    select auto_renew, expires_at
    from public.profiles
    where id = '00000000-0000-4000-89d0-000000000006'
  $$,
  $$ values (true, '2028-03-14 15:00+00'::timestamptz) $$,
  'auto-renew stays on: the payment the website wrote to Zeffy for a check has no subscription'
);

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000c2', '00000000-0000-4000-89d0-000000000007', 'check',
      'artist', 5000, '2026-11-28 18:00+00', '2027-03-14 15:00+00', '2028-03-14 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'Fay''s check is recorded'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-fay', '00000000-0000-4000-89d0-000000000007', '2028-03-14 15:00+00',
      '2029-03-14 15:00+00', 'artist', false, 5000, 'usd', '2026-11-28 18:00+00', null, null,
      '{"id": "test-offline-zeffy-fay", "type": "manual"}'
    )
  $$,
  array['already_applied'],
  'Zeffy''s webhook for it comes first: the link step finds Fay''s check'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-zeffy-fay', '00000000-0000-4000-89d0-000000000007', '2028-03-14 15:00+00',
      '2029-03-14 15:00+00', 'artist', false, 5000, 'usd', '2026-11-28 18:00+00', null, null,
      '{"id": "test-offline-zeffy-fay", "type": "manual"}'
    )
  $$,
  array['already_applied'],
  'payment.completed for it finds it applied'
);

select results_eq(
  $$
    select auto_renew
    from public.profiles
    where id = '00000000-0000-4000-89d0-000000000007'
  $$,
  array[true],
  'and auto-renew stays on in that order too'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-sub-fay', '00000000-0000-4000-89d0-000000000007', '2028-03-14 15:00+00',
      '2029-03-14 15:00+00', 'artist', false, 5000, 'usd', '2026-03-14 15:00+00', null, null,
      '{"type": "online"}'
    )
  $$,
  array['already_applied'],
  'Fay stops her renewal: her subscription''s payment comes again, no longer renewing'
);

select results_eq(
  $$
    select auto_renew, expires_at
    from public.profiles
    where id = '00000000-0000-4000-89d0-000000000007'
  $$,
  $$ values (false, '2028-03-14 15:00+00'::timestamptz) $$,
  'auto-renew turns off: the later check doesn''t keep that payment from deciding it'
);

reset role;

-- Gus, an Individual member, pays a check for Band on 28 November. The Individual payment he made
-- on Zeffy on 20 November, on yearly auto-renew, reaches the website only after that (the nightly
-- reconciliation picks it up): it's applied as a new payment. auto-renew follows it, since the
-- later check has no subscription, and the level stays the check's, the latest payment of any kind.
insert into auth.users (id, email)
values ('00000000-0000-4000-89d0-000000000008', 'test.offline.gus@example.com');

update public.profiles
set level = 'individual', expires_at = '2027-06-01 15:00+00', joined_at = '2026-06-01 15:00+00',
  auto_renew = false
where id = '00000000-0000-4000-89d0-000000000008';

set local role service_role;

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000c3', '00000000-0000-4000-89d0-000000000008', 'check',
      'artist', 5000, '2026-11-28 18:00+00', '2027-06-01 15:00+00', '2028-06-01 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'Gus''s check is recorded'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-sub-gus', '00000000-0000-4000-89d0-000000000008', '2028-06-01 15:00+00',
      '2029-06-01 15:00+00', 'individual', true, 3000, 'usd', '2026-11-20 18:00+00', null, null,
      '{"id": "test-offline-sub-gus", "type": "online"}'
    )
  $$,
  array['applied'],
  'his earlier Zeffy payment, on yearly auto-renew, reaches the website after the check'
);

select results_eq(
  $$
    select auto_renew, level, expires_at
    from public.profiles
    where id = '00000000-0000-4000-89d0-000000000008'
  $$,
  $$ values (true, 'artist'::public.membership_level, '2029-06-01 15:00+00'::timestamptz) $$,
  'auto-renew follows that Zeffy payment, and the level stays the later check''s'
);

reset role;

-- A payment recorded by hand in Zeffy that went to the review list first, so it changed no
-- membership (20261201000546_link_flagged_manual_payment.sql): its rate wasn't in the level mapping
-- yet, or the buyer's address was the member's former one. Processed again, it's the member's
-- waiting check or cash payment, as one that wasn't flagged is: it's linked to it, the flag's row
-- goes, and the check carries the flag's review. Hal (a Band member until 1 June 2027) and Ivy go
-- through the functions; Jo, Lou and Kit start from rows as the functions would have left them.
insert into auth.users (id, email)
values
  ('00000000-0000-4000-89d0-000000000009', 'test.offline.hal@example.com'),
  ('00000000-0000-4000-89d0-00000000000a', 'test.offline.ivy@example.com'),
  ('00000000-0000-4000-89d0-00000000000b', 'test.offline.jo@example.com'),
  ('00000000-0000-4000-89d0-00000000000c', 'test.offline.lou@example.com'),
  ('00000000-0000-4000-89d0-00000000000d', 'test.offline.kit@example.com');

update public.profiles
set level = 'artist', expires_at = '2027-06-01 15:00+00', joined_at = '2026-06-01 15:00+00'
where id = '00000000-0000-4000-89d0-000000000009';

update public.profiles
set level = 'individual', expires_at = '2027-02-15 15:00+00', joined_at = '2026-02-15 15:00+00'
where id = '00000000-0000-4000-89d0-00000000000a';

-- Jo's check is waiting for Zeffy. Its payment, recorded by hand on a rate the level mapping didn't
-- have, was dismissed from the review list (it's the check) before anyone mapped the rate.
update public.profiles
set level = 'artist', expires_at = '2028-04-01 15:00+00', joined_at = '2026-04-01 15:00+00'
where id = '00000000-0000-4000-89d0-00000000000b';

-- Lou's check is waiting for Zeffy too. Its payment was flagged refunded in full before it changed
-- a membership; Zeffy shows it as paid again now.
update public.profiles
set level = 'individual', expires_at = '2028-05-01 15:00+00', joined_at = '2026-05-01 15:00+00'
where id = '00000000-0000-4000-89d0-00000000000c';

-- Kit's payment, flagged for its rate, was applied as a payment of its own once the rate was mapped
-- (no check was waiting then). His check, paid later, is waiting for Zeffy, and so is a payment he
-- made online, flagged for its rate too.
update public.profiles
set level = 'artist', expires_at = '2029-07-01 15:00+00', joined_at = '2026-07-01 15:00+00'
where id = '00000000-0000-4000-89d0-00000000000d';

insert into public.payments (
  profile_id, kind, amount_cents, paid_at, level, period_end, in_zeffy, request_id
)
values
  ('00000000-0000-4000-89d0-00000000000b', 'check', 5000, '2026-11-28 18:00+00', 'artist',
    '2028-04-01 15:00+00', false, '00000000-0000-4000-89d0-0000000000d3'),
  ('00000000-0000-4000-89d0-00000000000c', 'check', 3000, '2026-11-28 18:00+00', 'individual',
    '2028-05-01 15:00+00', false, '00000000-0000-4000-89d0-0000000000d4'),
  ('00000000-0000-4000-89d0-00000000000d', 'check', 5000, '2026-11-28 18:00+00', 'artist',
    '2029-07-01 15:00+00', false, '00000000-0000-4000-89d0-0000000000d5');

insert into public.payments (
  profile_id, kind, amount_cents, paid_at, level, period_end, zeffy_payment_id, zeffy_details,
  review_reason, flagged_at, reviewed_at, reviewed_by, review_outcome
)
values
  ('00000000-0000-4000-89d0-00000000000b', 'zeffy', 5000, '2026-11-28 18:00+00', null, null,
    'test-offline-flag-jo', '{"id": "test-offline-flag-jo", "type": "manual"}', 'unmapped_rate',
    '2026-11-28 19:00+00', '2026-11-28 20:00+00', '00000000-0000-4000-89d0-000000000005',
    'dismissed'),
  ('00000000-0000-4000-89d0-00000000000c', 'zeffy', 3000, '2026-11-28 18:00+00', 'individual',
    null, 'test-offline-flag-lou', '{"id": "test-offline-flag-lou", "type": "manual"}',
    'refunded', '2026-11-28 19:00+00', null, null, null),
  ('00000000-0000-4000-89d0-00000000000d', 'zeffy', 5000, '2026-11-20 18:00+00', 'artist',
    '2028-07-01 15:00+00', 'test-offline-flag-kit',
    '{"id": "test-offline-flag-kit", "type": "manual"}', 'unmapped_rate', '2026-11-20 19:00+00',
    '2026-11-21 08:00+00', null, 'reprocessed'),
  ('00000000-0000-4000-89d0-00000000000d', 'zeffy', 5000, '2026-11-29 18:00+00', null, null,
    'test-offline-flag-kit-online', '{"id": "test-offline-flag-kit-online", "type": "online"}',
    'unmapped_rate', '2026-11-29 19:00+00', null, null, null);

set local role service_role;

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000d1', '00000000-0000-4000-89d0-000000000009', 'check',
      'artist', 5000, '2026-11-29 18:00+00', '2027-06-01 15:00+00', '2028-06-01 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'Hal''s check is recorded'
);

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-offline-flag-hal', 'unmapped_rate', '00000000-0000-4000-89d0-000000000009', null,
      5000, 'usd', '2026-11-29 18:00+00', '{"id": "test-offline-flag-hal", "type": "manual"}'
    )
  $$,
  array['flagged'],
  'a volunteer records it in Zeffy by hand, on a rate the level mapping doesn''t have: flagged'
);

select results_eq(
  $$
    select outcome, payment_id, expires_at, first_membership, welcome_due
    from public.apply_zeffy_payment(
      'test-offline-flag-hal', '00000000-0000-4000-89d0-000000000009', '2028-06-01 15:00+00',
      '2029-06-01 15:00+00', 'artist', false, 5000, 'usd', '2026-11-29 18:00+00', 'Hal', 'Brook',
      '{"id": "test-offline-flag-hal", "type": "manual"}'
    )
  $$,
  $$
    select 'linked'::text, id, '2028-06-01 15:00+00'::timestamptz, false, false
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000d1'
  $$,
  'processed again once the rate is mapped, it''s Hal''s check: linked, not a second year'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy, zeffy_error, zeffy_details, review_reason, reviewed_at,
      reviewed_by, review_outcome
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000d1'
  $$,
  $$
    values (
      'test-offline-flag-hal', true, null::text,
      '{"id": "test-offline-flag-hal", "type": "manual"}'::jsonb,
      'unmapped_rate'::public.payment_review_reason, now(), null::uuid,
      'reprocessed'::public.payment_review_outcome
    )
  $$,
  'the check gets the Zeffy id and details, is in Zeffy, and carries the flag, closed by the site'
);

select results_eq(
  $$
    select count(*)::integer, max(p.expires_at)
    from public.payments as pay
    join public.profiles as p on p.id = pay.profile_id
    where pay.profile_id = '00000000-0000-4000-89d0-000000000009'
  $$,
  $$ values (1, '2028-06-01 15:00+00'::timestamptz) $$,
  'the flag''s row is gone: one payment, one year'
);

select results_eq(
  $$
    select outcome, payment_id
    from public.apply_zeffy_payment(
      'test-offline-flag-hal', '00000000-0000-4000-89d0-000000000009', '2028-06-01 15:00+00',
      '2029-06-01 15:00+00', 'artist', false, 5000, 'usd', '2026-11-29 18:00+00', 'Hal', 'Brook',
      '{"id": "test-offline-flag-hal", "type": "manual"}'
    )
  $$,
  $$
    select 'already_applied'::text, id
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000d1'
  $$,
  'read again later (payment.updated), the payment is found applied, as the check'
);

select results_eq(
  $$
    select outcome
    from public.flag_zeffy_payment(
      'test-offline-flag-ivy', 'unmatched', '00000000-0000-4000-89d0-00000000000a', 'individual',
      3000, 'usd', '2026-11-29 18:00+00', '{"id": "test-offline-flag-ivy", "type": "manual"}'
    )
  $$,
  array['flagged'],
  'a payment recorded by hand under Ivy''s former address is flagged unmatched'
);

select results_eq(
  $$
    select outcome
    from public.record_offline_payment(
      '00000000-0000-4000-89d0-0000000000d2', '00000000-0000-4000-89d0-00000000000a', 'cash',
      'individual', 3000, '2026-11-29 18:00+00', '2027-02-15 15:00+00', '2028-02-15 15:00+00',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  array['recorded'],
  'then her cash payment is recorded'
);

select results_eq(
  $$
    select outcome, payment_id, expires_at
    from public.apply_zeffy_payment(
      'test-offline-flag-ivy', '00000000-0000-4000-89d0-00000000000a', '2028-02-15 15:00+00',
      '2029-02-15 15:00+00', 'individual', false, 3000, 'usd', '2026-11-29 18:00+00', 'Ivy',
      null, '{"id": "test-offline-flag-ivy", "type": "manual"}',
      '00000000-0000-4000-89d0-000000000005'
    )
  $$,
  $$
    select 'linked'::text, id, '2028-02-15 15:00+00'::timestamptz
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000d2'
  $$,
  'applied to her from the review list, it''s linked to the cash payment recorded after it'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy, review_reason, reviewed_at, reviewed_by, review_outcome
    from public.payments
    where profile_id = '00000000-0000-4000-89d0-00000000000a'
  $$,
  $$
    values (
      'test-offline-flag-ivy', true, 'unmatched'::public.payment_review_reason, now(),
      '00000000-0000-4000-89d0-000000000005'::uuid, 'reprocessed'::public.payment_review_outcome
    )
  $$,
  'Ivy has one payment, in Zeffy, with the flag closed by the membership manager'
);

select results_eq(
  $$
    select outcome, payment_id
    from public.apply_zeffy_payment(
      'test-offline-flag-jo', '00000000-0000-4000-89d0-00000000000b', '2028-04-01 15:00+00',
      '2029-04-01 15:00+00', 'artist', false, 5000, 'usd', '2026-11-28 18:00+00', 'Jo', null,
      '{"id": "test-offline-flag-jo", "type": "manual"}'
    )
  $$,
  $$
    select 'linked'::text, id
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000d3'
  $$,
  'a flag dismissed before doesn''t stop the link, when the payment is read again'
);

select results_eq(
  $$
    select zeffy_payment_id, review_reason, flagged_at, reviewed_at, reviewed_by, review_outcome
    from public.payments
    where profile_id = '00000000-0000-4000-89d0-00000000000b'
  $$,
  $$
    values (
      'test-offline-flag-jo', 'unmapped_rate'::public.payment_review_reason,
      '2026-11-28 19:00+00'::timestamptz, '2026-11-28 20:00+00'::timestamptz,
      '00000000-0000-4000-89d0-000000000005'::uuid, 'dismissed'::public.payment_review_outcome
    )
  $$,
  'Jo has one payment, the check, with the Zeffy id and the review as it was'
);

select results_eq(
  $$
    select outcome, payment_id
    from public.apply_zeffy_payment(
      'test-offline-flag-lou', '00000000-0000-4000-89d0-00000000000c', '2028-05-01 15:00+00',
      '2029-05-01 15:00+00', 'individual', false, 3000, 'usd', '2026-11-28 18:00+00', 'Lou',
      null, '{"id": "test-offline-flag-lou", "type": "manual"}'
    )
  $$,
  $$
    select 'linked'::text, id
    from public.payments
    where request_id = '00000000-0000-4000-89d0-0000000000d4'
  $$,
  'one flagged refunded in full, then paid again in Zeffy, is linked too'
);

select results_eq(
  $$
    select zeffy_payment_id, in_zeffy, review_reason, flagged_at, reviewed_at
    from public.payments
    where profile_id = '00000000-0000-4000-89d0-00000000000c'
  $$,
  $$
    values (
      'test-offline-flag-lou', true, 'refunded'::public.payment_review_reason,
      '2026-11-28 19:00+00'::timestamptz, null::timestamptz
    )
  $$,
  'and its refund stays on the review list, on the check, for a person to look at'
);

select results_eq(
  $$
    select outcome, payment_id
    from public.apply_zeffy_payment(
      'test-offline-flag-kit', '00000000-0000-4000-89d0-00000000000d', '2029-07-01 15:00+00',
      '2030-07-01 15:00+00', 'artist', false, 5000, 'usd', '2026-11-20 18:00+00', 'Kit', null,
      '{"id": "test-offline-flag-kit", "type": "manual"}'
    )
  $$,
  $$
    select 'already_applied'::text, id
    from public.payments
    where zeffy_payment_id = 'test-offline-flag-kit'
  $$,
  'a flagged payment applied before is read again as applied: never linked to a later check'
);

select results_eq(
  $$
    select outcome
    from public.apply_zeffy_payment(
      'test-offline-flag-kit-online', '00000000-0000-4000-89d0-00000000000d',
      '2029-07-01 15:00+00', '2030-07-01 15:00+00', 'artist', false, 5000, 'usd',
      '2026-11-29 18:00+00', 'Kit', null, '{"id": "test-offline-flag-kit-online", "type": "online"}'
    )
  $$,
  array['applied'],
  'and a flagged payment made online is a payment of its own, whatever check is waiting'
);

select results_eq(
  $$
    select kind, zeffy_payment_id, period_end, in_zeffy
    from public.payments
    where profile_id = '00000000-0000-4000-89d0-00000000000d'
    order by paid_at
  $$,
  $$
    values
      ('zeffy'::public.payment_kind, 'test-offline-flag-kit', '2028-07-01 15:00+00'::timestamptz,
        true),
      ('check'::public.payment_kind, null, '2029-07-01 15:00+00'::timestamptz, false),
      ('zeffy'::public.payment_kind, 'test-offline-flag-kit-online',
        '2030-07-01 15:00+00'::timestamptz, true)
  $$,
  'the check still waits for Zeffy, beside the two Zeffy payments'
);

reset role;

select * from finish();
rollback;
