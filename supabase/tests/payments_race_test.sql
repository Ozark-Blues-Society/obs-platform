-- One Zeffy payment, two runs at the same moment: the races that the payment's lock in
-- apply_zeffy_payment and flag_zeffy_payment is there for
-- (supabase/migrations/20261130013856_zeffy_payment_lock.sql, op-0vy.43). payments_test.sql shows
-- that each function takes the lock; this shows what it stops:
--   - the same payment applied for two different members at once: the second run waits until the
--     first commits, then finds the payment applied, and the second member's membership doesn't
--     change;
--   - a deadlock between apply_zeffy_payment, which locks the member's row and then the payment's,
--     and flag_zeffy_payment, which locks the payment's row and then, recording the member, the
--     member's (for a new payment, its insert locks the member's row at once): each function waits
--     for the payment's lock before it locks either row, so neither can hold one of them while it
--     waits for the other;
--   - a check or cash payment from the members screen (A-1) whose Zeffy id the website stores
--     (record_offline_payment_in_zeffy, supabase/migrations/20261130073500_offline_payments.sql)
--     while the webhook applies the same Zeffy payment: whichever runs second finds the payment
--     linked, so one check gives one year.
--
-- pgTAP runs in one session, and the races need more, so this test runs them through dblink in
-- other sessions, in a throwaway database on the same server, as listing_messages_race_test.sql
-- does. The sessions wait for each other's locks, not for a set time, so the races happen the same
-- way on every run.
--
-- The throwaway database gets copies of the real functions, taken from this database's catalog,
-- the types they use, and profiles and payments tables with the columns they use. So the races
-- never touch this database's members or payments, and other test runs on the same stack don't
-- see them. It's dropped at the end; one left by an aborted run is dropped by the next run.
begin;
select plan(19);

create extension if not exists dblink with schema extensions;

-- The throwaway database, named after this session.
create function pg_temp.race_database() returns text
language sql
as $$ select 'payments_race_' || pg_backend_pid() $$;

-- How the sessions connect to a database on this server, as in listing_messages_race_test.sql: as
-- postgres with the local stack's password, to the address this session came in on. A statement
-- that hangs fails after 30 seconds.
create function pg_temp.connection(database text) returns text
language sql
as $$
  select format(
    'host=%s port=%s dbname=%s user=postgres password=postgres '
      || 'options=''-c statement_timeout=30s''',
    host(inet_server_addr()), inet_server_port(), database
  )
$$;

-- The sessions by name, with their process ids.
create temporary table race_sessions (name text primary key, pid integer not null);

-- The lock both functions take for a payment (payments_test.sql checks the same key).
create function pg_temp.payment_lock(zeffy_payment_id text) returns bigint
language sql
as $$ select hashtextextended('public.payments ' || zeffy_payment_id, 0) $$;

-- Waits until the session is waiting for an advisory lock: true, or false after 10 seconds.
create function pg_temp.waits_for_a_lock(session text) returns boolean
language plpgsql
as $$
begin
  for attempt in 1..1000 loop
    if exists (
      select
      from pg_locks
      where pid = (select pid from race_sessions where name = session)
        and locktype = 'advisory'
        and not granted
    ) then
      return true;
    end if;
    perform pg_sleep(0.01);
  end loop;
  return false;
end
$$;

do $$
declare
  here constant text := pg_temp.connection(current_database());
begin
  -- Throwaway databases of aborted runs: their sessions are gone.
  perform extensions.dblink_exec(here, format('drop database %I with (force)', datname))
  from pg_database
  where datname ~ '^payments_race_[0-9]+$'
    and substring(datname from '[0-9]+$')::integer not in (select pid from pg_stat_activity);
  perform extensions.dblink_exec(here, format('create database %I', pg_temp.race_database()));

  perform extensions.dblink_connect('race_setup', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_exec('race_setup', format(
    'create type public.%I as enum (%s)',
    t.typname,
    (
      select string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder)
      from pg_enum as e
      where e.enumtypid = t.oid
    )
  ))
  from pg_type as t
  where t.typnamespace = 'public'::regnamespace
    and t.typname in (
      'membership_level', 'membership_status', 'payment_kind', 'payment_review_reason',
      'payment_review_outcome'
    );
  perform extensions.dblink_exec('race_setup', 'create schema private');
  perform extensions.dblink_exec('race_setup', $sql$
    create table public.profiles (
      id uuid primary key,
      level public.membership_level,
      status public.membership_status,
      expires_at timestamptz,
      auto_renew boolean not null default false,
      joined_at timestamptz,
      first_name text,
      last_name text
    )
  $sql$);
  -- With the foreign keys: setting a payment's member locks the member's row, as in the real table.
  perform extensions.dblink_exec('race_setup', $sql$
    create table public.payments (
      id uuid primary key default gen_random_uuid(),
      profile_id uuid references public.profiles (id),
      kind public.payment_kind not null,
      amount_cents integer not null,
      currency text not null,
      paid_at timestamptz not null,
      level public.membership_level,
      period_end timestamptz,
      zeffy_payment_id text unique,
      zeffy_details jsonb,
      review_reason public.payment_review_reason,
      flagged_at timestamptz,
      reviewed_at timestamptz,
      reviewed_by uuid references public.profiles (id),
      review_outcome public.payment_review_outcome,
      welcome_due boolean not null default false,
      in_zeffy boolean not null default true,
      zeffy_error text
    )
  $sql$);
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'private.membership_status_at(timestamptz, timestamptz)'::regprocedure
  ));
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'public.apply_zeffy_payment(text, uuid, timestamptz, timestamptz, public.membership_level, '
      'boolean, integer, text, timestamptz, text, text, jsonb, uuid)'::regprocedure
  ));
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'public.flag_zeffy_payment(text, public.payment_review_reason, uuid, '
      'public.membership_level, integer, text, timestamptz, jsonb)'::regprocedure
  ));
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'public.record_offline_payment_in_zeffy(uuid, text, jsonb)'::regprocedure
  ));
  -- Members 1 to 3, with no membership yet, and a payment recorded before that nobody could be
  -- matched to.
  perform extensions.dblink_exec('race_setup', $sql$
    insert into public.profiles (id)
    values
      ('00000000-0000-4000-89b1-000000000001'),
      ('00000000-0000-4000-89b1-000000000002'),
      ('00000000-0000-4000-89b1-000000000003')
  $sql$);
  perform extensions.dblink_exec('race_setup', $sql$
    insert into public.payments (
      kind, amount_cents, currency, paid_at, zeffy_payment_id, review_reason, flagged_at
    )
    values ('zeffy', 3000, 'usd', '2026-06-01 15:00+00', 'race-pay-3', 'unmatched', now())
  $sql$);
  -- Members 4 and 5, each with a year from a check or cash payment recorded on the members screen
  -- that isn't in Zeffy yet (as record_offline_payment leaves it).
  perform extensions.dblink_exec('race_setup', $sql$
    insert into public.profiles (id, level, expires_at, joined_at)
    values
      ('00000000-0000-4000-89b1-000000000004', 'individual', '2027-06-01 15:00+00',
        '2026-06-01 15:00+00'),
      ('00000000-0000-4000-89b1-000000000005', 'artist', '2027-06-01 15:00+00',
        '2026-06-01 15:00+00')
  $sql$);
  perform extensions.dblink_exec('race_setup', $sql$
    insert into public.payments (
      id, profile_id, kind, amount_cents, currency, paid_at, level, period_end, in_zeffy
    )
    values
      ('00000000-0000-4000-89b1-0000000000a4', '00000000-0000-4000-89b1-000000000004', 'check',
        3000, 'usd', '2026-06-01 15:00+00', 'individual', '2027-06-01 15:00+00', false),
      ('00000000-0000-4000-89b1-0000000000a5', '00000000-0000-4000-89b1-000000000005', 'cash',
        5000, 'usd', '2026-06-01 15:00+00', 'artist', '2027-06-01 15:00+00', false)
  $sql$);

  perform extensions.dblink_connect(name, pg_temp.connection(pg_temp.race_database()))
  from unnest(array[
    'race_first', 'race_second', 'race_holder', 'race_apply', 'race_flag', 'race_flag_new',
    'race_site', 'race_webhook', 'race_webhook_first', 'race_site_second'
  ]) as name;
  insert into race_sessions (name, pid)
  select name, t.pid
  from unnest(array[
      'race_first', 'race_second', 'race_holder', 'race_apply', 'race_flag', 'race_flag_new',
      'race_site', 'race_webhook', 'race_webhook_first', 'race_site_second'
    ]) as name,
    extensions.dblink(name, 'select pg_backend_pid()') as t (pid integer);
end
$$;

-- The same payment for two members at once. The first run (an administrator recording a check for
-- member 1), in one transaction: apply the payment, take a lock of its own to show it has, wait
-- until the second run is waiting for a lock (giving up after 10 seconds), commit. The second
-- (Zeffy's webhook for it, matched to member 2 by the buyer's email) starts once the first has
-- applied the payment, before it commits.

do $$
declare
  first_pid constant integer := (select pid from race_sessions where name = 'race_first');
  second_pid constant integer := (select pid from race_sessions where name = 'race_second');
begin
  perform extensions.dblink_send_query('race_first', format($sql$
    do $first$
    begin
      perform public.apply_zeffy_payment(
        'race-pay-1', '00000000-0000-4000-89b1-000000000001', null, '2027-06-01 15:00+00', 'artist',
        false, 5000, 'usd', '2026-06-01 15:00+00', null, null, '{}'
      );
      perform pg_advisory_xact_lock(1);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %1$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %1$s and not granted) then
        raise exception 'the second run never waited for the first';
      end if;
    end
    $first$
  $sql$, second_pid));

  for attempt in 1..1000 loop
    exit when exists (
      select
      from pg_locks
      where pid = first_pid
        and locktype = 'advisory'
        and granted
        and classid = 0
        and objid = 1
        and objsubid = 1
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query('race_second', $sql$
    select outcome
    from public.apply_zeffy_payment(
      'race-pay-1', '00000000-0000-4000-89b1-000000000002', null, '2027-06-01 15:00+00', 'artist',
      false, 5000, 'usd', '2026-06-01 15:00+00', null, null, '{}'
    )
  $sql$);
end
$$;

select is(
  (select status from extensions.dblink_get_result('race_first', false) as t (status text)),
  'DO',
  'the first run applies the payment for member 1 and commits while the second waits'
);

select is(
  (select outcome from extensions.dblink_get_result('race_second', false) as t (outcome text)),
  'already_applied',
  'the second run, for member 2, started before the first committed, then finds the payment '
    || 'applied'
);

select results_eq(
  $$
    select profile_id, period_end
    from extensions.dblink('race_setup', $sql$
      select profile_id::text, period_end from public.payments where zeffy_payment_id = 'race-pay-1'
    $sql$) as t (profile_id text, period_end timestamptz)
  $$,
  $$ values ('00000000-0000-4000-89b1-000000000001', '2027-06-01 15:00+00'::timestamptz) $$,
  'the payment stays recorded for member 1, with the year it gave'
);

select results_eq(
  $$
    select id, expires_at
    from extensions.dblink('race_setup', $sql$
      select id::text, expires_at
      from public.profiles
      where id in ('00000000-0000-4000-89b1-000000000001', '00000000-0000-4000-89b1-000000000002')
      order by id
    $sql$) as t (id text, expires_at timestamptz)
  $$,
  $$
    values
      ('00000000-0000-4000-89b1-000000000001', '2027-06-01 15:00+00'::timestamptz),
      ('00000000-0000-4000-89b1-000000000002', null)
  $$,
  'member 1 has the year and member 2''s membership doesn''t change: one payment, one year'
);

-- apply_zeffy_payment waits for the payment's lock before it locks the member's row. Another run
-- holds the payment's lock (taken by hand here, the way both functions take it) when member 3's
-- payment is sent.

do $$
begin
  perform 1
  from extensions.dblink(
    'race_holder', format('select pg_advisory_lock(%s)', pg_temp.payment_lock('race-pay-2'))
  ) as t (locked text);
  perform extensions.dblink_send_query('race_apply', $sql$
    select outcome
    from public.apply_zeffy_payment(
      'race-pay-2', '00000000-0000-4000-89b1-000000000003', null, '2027-06-01 15:00+00', 'artist',
      false, 5000, 'usd', '2026-06-01 15:00+00', null, null, '{}'
    )
  $sql$);
end
$$;

select ok(
  pg_temp.waits_for_a_lock('race_apply'),
  'apply_zeffy_payment waits while another run holds the payment''s lock'
);

select is(
  (
    select unlocked
    from extensions.dblink('race_setup', $sql$
      select count(*)::integer
      from (
        select
        from public.profiles
        where id = '00000000-0000-4000-89b1-000000000003'
        for update skip locked
      ) as free
    $sql$) as t (unlocked integer)
  ),
  1,
  'and doesn''t hold the member''s row meanwhile: a run of flag_zeffy_payment holding the lock '
    || 'may need it'
);

do $$
begin
  perform 1
  from extensions.dblink(
    'race_holder', format('select pg_advisory_unlock(%s)', pg_temp.payment_lock('race-pay-2'))
  ) as t (unlocked boolean);
end
$$;

select is(
  (select outcome from extensions.dblink_get_result('race_apply', false) as t (outcome text)),
  'applied',
  'then applies the payment once the lock is free'
);

-- flag_zeffy_payment waits for the payment's lock before it locks the payment's row: the payment
-- nobody could be matched to, flagged again for member 3 with a rate that isn't mapped.

do $$
begin
  perform 1
  from extensions.dblink(
    'race_holder', format('select pg_advisory_lock(%s)', pg_temp.payment_lock('race-pay-3'))
  ) as t (locked text);
  perform extensions.dblink_send_query('race_flag', $sql$
    select outcome
    from public.flag_zeffy_payment(
      'race-pay-3', 'unmapped_rate', '00000000-0000-4000-89b1-000000000003', null, 3000, 'usd',
      '2026-06-01 15:00+00', '{}'
    )
  $sql$);
end
$$;

select ok(
  pg_temp.waits_for_a_lock('race_flag'),
  'flag_zeffy_payment waits while another run holds the payment''s lock'
);

select is(
  (
    select unlocked
    from extensions.dblink('race_setup', $sql$
      select count(*)::integer
      from (
        select from public.payments where zeffy_payment_id = 'race-pay-3' for update skip locked
      ) as free
    $sql$) as t (unlocked integer)
  ),
  1,
  'and doesn''t hold the payment''s row meanwhile: a run of apply_zeffy_payment holding the lock '
    || 'needs it'
);

do $$
begin
  perform 1
  from extensions.dblink(
    'race_holder', format('select pg_advisory_unlock(%s)', pg_temp.payment_lock('race-pay-3'))
  ) as t (unlocked boolean);
end
$$;

select is(
  (select outcome from extensions.dblink_get_result('race_flag', false) as t (outcome text)),
  'flagged',
  'then flags the payment once the lock is free'
);

-- And before it records a new payment: recording the member locks the member's row (the foreign
-- key check), which a run of apply_zeffy_payment holding the lock needs. A payment nobody has
-- recorded yet, flagged for member 2.

do $$
begin
  perform 1
  from extensions.dblink(
    'race_holder', format('select pg_advisory_lock(%s)', pg_temp.payment_lock('race-pay-4'))
  ) as t (locked text);
  perform extensions.dblink_send_query('race_flag_new', $sql$
    select outcome
    from public.flag_zeffy_payment(
      'race-pay-4', 'unmapped_rate', '00000000-0000-4000-89b1-000000000002', null, 3000, 'usd',
      '2026-06-01 15:00+00', '{}'
    )
  $sql$);
end
$$;

select ok(
  pg_temp.waits_for_a_lock('race_flag_new'),
  'flag_zeffy_payment waits while another run holds a new payment''s lock'
);

select is(
  (
    select unlocked
    from extensions.dblink('race_setup', $sql$
      select count(*)::integer
      from (
        select
        from public.profiles
        where id = '00000000-0000-4000-89b1-000000000002'
        for update skip locked
      ) as free
    $sql$) as t (unlocked integer)
  ),
  1,
  'and hasn''t recorded it for the member meanwhile, which would hold the member''s row'
);

do $$
begin
  perform 1
  from extensions.dblink(
    'race_holder', format('select pg_advisory_unlock(%s)', pg_temp.payment_lock('race-pay-4'))
  ) as t (unlocked boolean);
end
$$;

select is(
  (select outcome from extensions.dblink_get_result('race_flag_new', false) as t (outcome text)),
  'flagged',
  'then records and flags the new payment once the lock is free'
);

-- A check from the members screen, and Zeffy's webhook for the payment the website wrote for it.
-- The website stores the payment's Zeffy id (record_offline_payment_in_zeffy) in one transaction:
-- it takes a lock of its own to show it has, waits until the webhook's run is waiting for a lock
-- (giving up after 10 seconds), and commits. The webhook's run starts once the website has stored
-- the id, before it commits. Without the payment's lock, the webhook wouldn't see the id yet, and
-- would apply the payment as a new one: a second year for one check.

do $$
declare
  site_pid constant integer := (select pid from race_sessions where name = 'race_site');
  webhook_pid constant integer := (select pid from race_sessions where name = 'race_webhook');
begin
  perform extensions.dblink_send_query('race_site', format($sql$
    do $site$
    begin
      if public.record_offline_payment_in_zeffy(
        '00000000-0000-4000-89b1-0000000000a4', 'race-pay-5', '{"type": "manual"}'
      ) <> 'recorded' then
        raise exception 'the website didn''t record the Zeffy id';
      end if;
      perform pg_advisory_xact_lock(3);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %1$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %1$s and not granted) then
        raise exception 'the webhook''s run never waited for the website';
      end if;
    end
    $site$
  $sql$, webhook_pid));

  for attempt in 1..1000 loop
    exit when exists (
      select
      from pg_locks
      where pid = site_pid
        and locktype = 'advisory'
        and granted
        and classid = 0
        and objid = 3
        and objsubid = 1
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query('race_webhook', $sql$
    select outcome
    from public.apply_zeffy_payment(
      'race-pay-5', '00000000-0000-4000-89b1-000000000004', '2027-06-01 15:00+00',
      '2028-06-01 15:00+00', 'individual', false, 3000, 'usd', '2026-06-01 15:00+00', null, null,
      '{"type": "manual"}'
    )
  $sql$);
end
$$;

select is(
  (select status from extensions.dblink_get_result('race_site', false) as t (status text)),
  'DO',
  'the website stores the Zeffy id of the check it wrote and commits while the webhook waits'
);

select is(
  (select outcome from extensions.dblink_get_result('race_webhook', false) as t (outcome text)),
  'already_applied',
  'the webhook''s run for that payment, started before the website committed, then finds it '
    || 'recorded'
);

select results_eq(
  $$
    select id, kind, zeffy_payment_id, period_end, expires_at
    from extensions.dblink('race_setup', $sql$
      select pay.id::text, pay.kind::text, pay.zeffy_payment_id, pay.period_end, p.expires_at
      from public.payments as pay
      join public.profiles as p on p.id = pay.profile_id
      where pay.profile_id = '00000000-0000-4000-89b1-000000000004'
    $sql$) as t (id text, kind text, zeffy_payment_id text, period_end timestamptz,
      expires_at timestamptz)
  $$,
  $$
    values (
      '00000000-0000-4000-89b1-0000000000a4', 'check', 'race-pay-5',
      '2027-06-01 15:00+00'::timestamptz, '2027-06-01 15:00+00'::timestamptz
    )
  $$,
  'member 4 keeps one payment, the check, with its Zeffy id, and one year from it'
);

-- The other way round: the webhook's run links a cash payment first (apply_zeffy_payment's link
-- step) and commits once the website's run is waiting for a lock; the website then stores the
-- same Zeffy id.

do $$
declare
  webhook_pid constant integer := (select pid from race_sessions where name = 'race_webhook_first');
  site_pid constant integer := (select pid from race_sessions where name = 'race_site_second');
begin
  perform extensions.dblink_send_query('race_webhook_first', format($sql$
    do $webhook$
    begin
      if (
        select outcome
        from public.apply_zeffy_payment(
          'race-pay-6', '00000000-0000-4000-89b1-000000000005', '2027-06-01 15:00+00',
          '2028-06-01 15:00+00', 'artist', false, 5000, 'usd', '2026-06-01 15:00+00', null, null,
          '{"type": "manual"}'
        )
      ) <> 'already_applied' then
        raise exception 'the webhook didn''t link the cash payment';
      end if;
      perform pg_advisory_xact_lock(4);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %1$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %1$s and not granted) then
        raise exception 'the website''s run never waited for the webhook';
      end if;
    end
    $webhook$
  $sql$, site_pid));

  for attempt in 1..1000 loop
    exit when exists (
      select
      from pg_locks
      where pid = webhook_pid
        and locktype = 'advisory'
        and granted
        and classid = 0
        and objid = 4
        and objsubid = 1
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query('race_site_second', $sql$
    select public.record_offline_payment_in_zeffy(
      '00000000-0000-4000-89b1-0000000000a5', 'race-pay-6', '{"type": "manual"}'
    )
  $sql$);
end
$$;

select is(
  (select status from extensions.dblink_get_result('race_webhook_first', false) as t (status text)),
  'DO',
  'the webhook links the cash payment to its Zeffy payment and commits while the website waits'
);

select is(
  (
    select outcome
    from extensions.dblink_get_result('race_site_second', false) as t (outcome text)
  ),
  'already_recorded',
  'the website, storing the same Zeffy id, then finds it stored'
);

select results_eq(
  $$
    select id, zeffy_payment_id, in_zeffy, period_end, expires_at
    from extensions.dblink('race_setup', $sql$
      select pay.id::text, pay.zeffy_payment_id, pay.in_zeffy, pay.period_end, p.expires_at
      from public.payments as pay
      join public.profiles as p on p.id = pay.profile_id
      where pay.profile_id = '00000000-0000-4000-89b1-000000000005'
    $sql$) as t (id text, zeffy_payment_id text, in_zeffy boolean, period_end timestamptz,
      expires_at timestamptz)
  $$,
  $$
    values (
      '00000000-0000-4000-89b1-0000000000a5', 'race-pay-6', true,
      '2027-06-01 15:00+00'::timestamptz, '2027-06-01 15:00+00'::timestamptz
    )
  $$,
  'member 5 keeps one payment, in Zeffy, and one year from it'
);

do $$
begin
  perform extensions.dblink_disconnect(name)
  from unnest(extensions.dblink_get_connections()) as name;
  perform extensions.dblink_exec(
    pg_temp.connection(current_database()),
    format('drop database %I with (force)', pg_temp.race_database())
  );
end
$$;

select * from finish();
rollback;
