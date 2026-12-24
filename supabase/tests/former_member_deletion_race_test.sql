-- A payment that arrives while the daily job deletes a former member's records (decision 0033,
-- supabase/migrations/20261221233000_delete_former_members.sql). former_member_deletion_test.sql
-- shows who is deleted and what goes; this shows why delete_former_member() locks the member's row
-- first and then asks again whether they're due:
--   - a payment that renews them before the deletion gets to the row: they keep everything;
--   - so does a payment that goes to the review list meanwhile. It doesn't change the member's row,
--     only refers to it, so the lock has to wait for that too, and the question has to be a
--     statement of its own to see the payment;
--   - a payment that arrives once the deletion has the row waits, then finds the member gone. No
--     payment is left without its member.
--
-- pgTAP runs in one session, and the races need two, so this test runs them through dblink in other
-- sessions, in a throwaway database on the same server, as payments_race_test.sql does. The
-- sessions wait for each other's locks, not for a set time, so the races happen the same way on
-- every run.
--
-- The throwaway database gets copies of the real functions, taken from this database's catalog, and
-- tables with the columns they use. So the races never touch this database's members, and other
-- test runs on the same stack don't see them. It's dropped at the end; one left by an aborted run
-- is dropped by the next run.
begin;
select plan(6);

create extension if not exists dblink with schema extensions;

-- The throwaway database, named after this session.
create function pg_temp.race_database() returns text
language sql
as $$ select 'former_member_race_' || pg_backend_pid() $$;

-- How the sessions connect to a database on this server, as in payments_race_test.sql: as postgres
-- with the local stack's password, to the address this session came in on. A statement that hangs
-- fails after 30 seconds.
create function pg_temp.connection(database text) returns text
language sql
as $$
  select format(
    'host=%s port=%s dbname=%s user=postgres password=postgres '
      || 'options=''-c statement_timeout=30s''',
    host(inet_server_addr()), inet_server_port(), database
  )
$$;

do $$
declare
  here constant text := pg_temp.connection(current_database());
begin
  -- Throwaway databases of aborted runs: their sessions are gone.
  perform extensions.dblink_exec(here, format('drop database %I with (force)', datname))
  from pg_database
  where datname ~ '^former_member_race_[0-9]+$'
    and substring(datname from '[0-9]+$')::integer not in (select pid from pg_stat_activity);
  perform extensions.dblink_exec(here, format('create database %I', pg_temp.race_database()));

  perform extensions.dblink_connect('race_setup', pg_temp.connection(pg_temp.race_database()));
  -- With the foreign keys: a payment's insert locks its member's row, as in the real table.
  perform extensions.dblink_exec('race_setup', $sql$
    create schema private;
    create schema storage;
    create table storage.objects (bucket_id text, name text);
    create table public.profiles (
      id uuid primary key,
      expires_at timestamptz
    );
    create table public.user_roles (profile_id uuid references public.profiles (id));
    create table public.payments (
      profile_id uuid references public.profiles (id) on delete set null,
      review_reason text,
      reviewed_at timestamptz
    );
    create table public.listing_photo_deletions (photo_path text primary key);
    create table public.gig_sender_removals (profile_id uuid primary key);
    -- The real one deletes the account in Supabase Auth, and the profile goes with it.
    create function private.delete_account(p_user_id uuid) returns void
    language sql
    as $account$ delete from public.profiles where id = p_user_id $account$;
  $sql$);
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'public.former_members_to_delete(timestamptz)'::regprocedure
  ));
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'public.delete_former_member(uuid, timestamptz)'::regprocedure
  ));
  -- Three members whose membership ended in 1995, each with a payment. The job runs on June 15,
  -- 2001, as in former_member_deletion_test.sql.
  perform extensions.dblink_exec('race_setup', $sql$
    insert into public.profiles (id, expires_at)
    select ('00000000-0000-4000-8a71-00000000000' || n)::uuid, '1995-01-10 18:00+00'
    from generate_series(1, 3) as n;
    insert into public.payments (profile_id) select id from public.profiles;
    -- A payment for the review list, as flag_zeffy_payment records it. Answers how it went.
    create function public.flag_payment(p_profile_id uuid) returns text
    language plpgsql
    as $flag$
    begin
      insert into public.payments (profile_id, review_reason) values (p_profile_id, 'unmatched');
      return 'recorded';
    exception
      when others then return sqlstate;
    end
    $flag$;
  $sql$);
end
$$;

-- Runs two statements in two sessions so that they overlap: the first keeps its transaction open
-- until the second is waiting for a lock (giving up after 10 seconds), then commits. Returns what
-- the second answered.
create function pg_temp.race(first text, second text) returns text
language plpgsql
as $$
declare
  first_pid integer;
  second_pid integer;
  first_status text;
  answer text;
begin
  perform extensions.dblink_connect(name, pg_temp.connection(pg_temp.race_database()))
  from unnest(array['race_first', 'race_second']) as name;
  select pid into first_pid
  from extensions.dblink('race_first', 'select pg_backend_pid()') as t (pid integer);
  select pid into second_pid
  from extensions.dblink('race_second', 'select pg_backend_pid()') as t (pid integer);

  perform extensions.dblink_send_query('race_first', format($sql$
    do $first$
    begin
      %1$s;
      -- Shows that the statement above is done.
      perform pg_advisory_xact_lock(1);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %2$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %2$s and not granted) then
        raise exception 'the second session never waited for the first';
      end if;
    end
    $first$
  $sql$, first, second_pid));
  for attempt in 1..1000 loop
    exit when exists (
      select from pg_locks where pid = first_pid and locktype = 'advisory' and granted
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query('race_second', second);

  select status into first_status
  from extensions.dblink_get_result('race_first', false) as t (status text);
  select result into answer
  from extensions.dblink_get_result('race_second', false) as t (result text);
  perform extensions.dblink_disconnect(name) from unnest(array['race_first', 'race_second']) as name;
  if first_status is distinct from 'DO' then
    return 'the first session failed';
  end if;
  return answer;
end
$$;

-- What's left of a member: their expiry, and how many payments they have.
create function pg_temp.left_of(n integer) returns table (expires_at timestamptz, payments integer)
language sql
as $$
  select t.expires_at, t.payments
  from extensions.dblink('race_setup', format($sql$
    select p.expires_at, (select count(*)::integer from public.payments where profile_id = p.id)
    from public.profiles as p
    where p.id = '00000000-0000-4000-8a71-00000000000%s'
  $sql$, n)) as t (expires_at timestamptz, payments integer)
$$;

select is(
  pg_temp.race(
    $$
      update public.profiles set expires_at = '2002-06-15 18:00+00'
      where id = '00000000-0000-4000-8a71-000000000001'
    $$,
    $$
      select public.delete_former_member(
        '00000000-0000-4000-8a71-000000000001', '2001-06-15 13:00+00'
      )::text
    $$
  ),
  'false',
  'a deletion that waits for a payment that renews the member doesn''t happen'
);

select results_eq(
  $$ select * from pg_temp.left_of(1) $$,
  $$ values ('2002-06-15 18:00+00'::timestamptz, 1) $$,
  'the renewed member keeps their account and their payments'
);

select is(
  pg_temp.race(
    $$ perform public.flag_payment('00000000-0000-4000-8a71-000000000002') $$,
    $$
      select public.delete_former_member(
        '00000000-0000-4000-8a71-000000000002', '2001-06-15 13:00+00'
      )::text
    $$
  ),
  'false',
  'nor does one that waits for a payment that goes to the review list'
);

select results_eq(
  $$ select * from pg_temp.left_of(2) $$,
  $$ values ('1995-01-10 18:00+00'::timestamptz, 2) $$,
  'that member keeps everything too, with the payment for staff to look at'
);

select is(
  pg_temp.race(
    $$
      perform public.delete_former_member(
        '00000000-0000-4000-8a71-000000000003', '2001-06-15 13:00+00'
      )
    $$,
    $$ select public.flag_payment('00000000-0000-4000-8a71-000000000003') $$
  ),
  '23503',
  'a payment that arrives during a deletion waits, then finds the member gone'
);

select results_eq(
  $$
    select members, without_member
    from extensions.dblink('race_setup', $sql$
      select
        (
          select count(*)::integer from public.profiles
          where id = '00000000-0000-4000-8a71-000000000003'
        ),
        (select count(*)::integer from public.payments where profile_id is null)
    $sql$) as t (members integer, without_member integer)
  $$,
  $$ values (0, 0) $$,
  'the member is deleted, and no payment is left without its member'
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
