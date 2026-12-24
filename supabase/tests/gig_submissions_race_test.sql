-- Two gigs a member sends at the same moment can't both slip past the limits: the race the lock in
-- record_gig_submission() (supabase/migrations/20261221232000_venue_event_submissions.sql) is
-- there for (backlog N-3). gig_submissions_test.sql shows the lock is taken; this shows it is taken
-- before both checks, the spacing and the day's limit.
--
-- pgTAP runs in one session, and the race needs two, so this test runs it through dblink between
-- two more sessions, in a throwaway database on the same server, as listing_messages_race_test.sql
-- does. In each race, one member sends two gigs:
--   - the first is recorded, then its transaction stays open until the second is waiting for a
--     lock, and commits;
--   - the second starts while the first is still open, so if it checked before taking the lock, it
--     would find no gig yet and be recorded too.
-- Each waits for the other's lock, not for a set time, so the race happens the same way on every
-- run. The first race has the spacing to refuse the second gig, the second race only the day's
-- limit (no spacing, one gig a day).
--
-- The throwaway database gets a copy of the real function, taken from this database's catalog, and
-- a gig_submissions table with the columns it uses. So the races never touch this database's rows,
-- and other test runs on the same stack don't see them. It's dropped at the end; one left by an
-- aborted run is dropped by the next run.
begin;
select plan(4);

create extension if not exists dblink with schema extensions;

-- The throwaway database, named after this session.
create function pg_temp.race_database() returns text
language sql
as $$ select 'gig_submissions_race_' || pg_backend_pid() $$;

-- How the sessions connect to a database on this server, as in listing_messages_race_test.sql: as
-- postgres with the local stack's password, to the address this session came in on (dblink accepts
-- a role that isn't a superuser only on a connection that asked for a password). A statement that
-- hangs fails after 30 seconds.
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
  where datname ~ '^gig_submissions_race_[0-9]+$'
    and substring(datname from '[0-9]+$')::integer not in (select pid from pg_stat_activity);
  perform extensions.dblink_exec(here, format('create database %I', pg_temp.race_database()));

  perform extensions.dblink_connect('race_setup', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_exec('race_setup', $sql$
    create table public.gig_submissions (
      id bigint generated always as identity primary key,
      profile_id uuid not null,
      submitted_at timestamptz not null default now(),
      venue_id text
    )
  $sql$);
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'public.record_gig_submission(uuid, integer, integer, text)'::regprocedure
  ));
  -- The second gig: 'recorded', or the error code that refused it.
  perform extensions.dblink_exec('race_setup', $sql$
    create function public.second_gig(min_seconds integer, daily_limit integer) returns text
    language plpgsql
    as $function$
    begin
      perform public.record_gig_submission(
        '00000000-0000-4000-8a10-000000000001', min_seconds, daily_limit
      );
      return 'recorded';
    exception
      when others then return sqlstate;
    end
    $function$
  $sql$);
end
$$;

-- Runs a race under these limits on two new sessions, and gives the first gig's command status
-- ('DO' once it's recorded and committed) and the second gig's outcome, as 'DO OB401', say.
create function pg_temp.race(min_seconds integer, daily_limit integer) returns text
language plpgsql
as $$
declare
  first_pid integer;
  second_pid integer;
  first_status text;
  second_outcome text;
begin
  perform extensions.dblink_exec('race_setup', 'delete from public.gig_submissions');
  perform extensions.dblink_connect('race_first', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_connect('race_second', pg_temp.connection(pg_temp.race_database()));
  select pid into first_pid
  from extensions.dblink('race_first', 'select pg_backend_pid()') as t (pid integer);
  select pid into second_pid
  from extensions.dblink('race_second', 'select pg_backend_pid()') as t (pid integer);

  -- The first gig, in one transaction: record it, which takes the gigs' lock, wait until the
  -- second is waiting for a lock (giving up after 10 seconds), commit.
  perform extensions.dblink_send_query('race_first', format($sql$
    do $first$
    begin
      perform public.record_gig_submission('00000000-0000-4000-8a10-000000000001', %1$s, %2$s);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %3$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %3$s and not granted) then
        raise exception 'the second gig never waited for the first';
      end if;
    end
    $first$
  $sql$, min_seconds, daily_limit, second_pid));

  -- Send the second once the first holds the lock.
  for attempt in 1..1000 loop
    exit when exists (
      select from pg_locks where pid = first_pid and locktype = 'advisory' and granted
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query(
    'race_second', format('select public.second_gig(%s, %s)', min_seconds, daily_limit)
  );

  select status into first_status
  from extensions.dblink_get_result('race_first', false) as t (status text);
  select outcome into second_outcome
  from extensions.dblink_get_result('race_second', false) as t (outcome text);
  perform extensions.dblink_disconnect('race_first');
  perform extensions.dblink_disconnect('race_second');
  return concat_ws(' ', coalesce(first_status, 'failed'), coalesce(second_outcome, 'failed'));
end
$$;

-- How many gigs the throwaway database recorded in the last race.
create function pg_temp.recorded() returns integer
language sql
as $$
  select gigs
  from extensions.dblink('race_setup', 'select count(*)::integer from public.gig_submissions')
    as t (gigs integer)
$$;

select is(
  pg_temp.race(30, 20),
  'DO OB401',
  'a gig sent while the member''s last is still being recorded waits for it, then counts it: '
    || 'too soon after it, it''s refused'
);

select is(pg_temp.recorded(), 1, 'one of the two gigs is recorded, not both');

select is(
  pg_temp.race(0, 1),
  'DO OB402',
  'with no spacing, the second gig still waits and counts the first: past one a day, it''s '
    || 'refused'
);

select is(pg_temp.recorded(), 1, 'one gig is recorded under a limit of one a day, not two');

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
