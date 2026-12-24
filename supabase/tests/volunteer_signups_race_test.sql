-- Two sign-ups sent at the same moment can't both slip under a daily limit: the race the lock in
-- record_volunteer_signup() (supabase/migrations/20261208160000_volunteer_signups.sql) is there
-- for (backlog P-5). volunteer_signups_test.sql shows the lock is taken; this shows it is taken
-- before every count, and that it is one lock for every sign-up, so a sign-up being recorded counts
-- against the next one whatever its addresses.
--
-- pgTAP runs in one session, and the race needs two, so this test runs it through dblink between
-- two more sessions, in a throwaway database on the same server, as listing_messages_race_test.sql
-- does. Under the site's limit of one sign-up a day, from two different email and network
-- addresses (a script spread over many):
--   - the first sign-up is recorded, then its transaction stays open until the second is waiting
--     for a lock, and commits;
--   - the second starts while the first is still open, so if it counted before taking the lock, or
--     took a lock of its own addresses, it would find no sign-up yet and be recorded too.
-- Then the same race from one email address on two networks, under the address's limit of one a
-- day. The address is counted first, so a lock taken after that count, or after the network's,
-- would let both through, and the coordinator would get two emails past the address's limit.
-- Each waits for the other's lock, not for a set time, so the race happens the same way on every
-- run.
--
-- The throwaway database gets a copy of the real function, taken from this database's catalog, and
-- a volunteer_signups table with the columns it uses. So the race never touches this database's
-- sign-ups, and other test runs on the same stack don't see it. It's dropped at the end; one left
-- by an aborted run is dropped by the next run.
begin;
select plan(6);

create extension if not exists dblink with schema extensions;

-- The throwaway database, named after this session.
create function pg_temp.race_database() returns text
language sql
as $$ select 'volunteer_signups_race_' || pg_backend_pid() $$;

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
  where datname ~ '^volunteer_signups_race_[0-9]+$'
    and substring(datname from '[0-9]+$')::integer not in (select pid from pg_stat_activity);
  perform extensions.dblink_exec(here, format('create database %I', pg_temp.race_database()));

  perform extensions.dblink_connect('race_setup', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_exec('race_setup', $sql$
    create table public.volunteer_signups (
      id bigint generated always as identity primary key,
      email_hash text not null,
      ip_hash text not null,
      signed_up_at timestamptz not null default now()
    )
  $sql$);
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'public.record_volunteer_signup(text, text, integer, integer, integer)'::regprocedure
  ));
  -- The second sign-up, from another email address on another network: 'recorded', or the error
  -- code that refused it.
  perform extensions.dblink_exec('race_setup', $sql$
    create function public.second_signup() returns text
    language plpgsql
    as $function$
    begin
      perform public.record_volunteer_signup(repeat('b', 64), repeat('2', 64), 20, 20, 1);
      return 'recorded';
    exception
      when others then return sqlstate;
    end
    $function$
  $sql$);

  -- The second sign-up of the second race, from the first's email address on another network.
  perform extensions.dblink_exec('race_setup', $sql$
    create function public.same_address_signup() returns text
    language plpgsql
    as $function$
    begin
      perform public.record_volunteer_signup(repeat('c', 64), repeat('4', 64), 1, 20, 20);
      return 'recorded';
    exception
      when others then return sqlstate;
    end
    $function$
  $sql$);

  perform extensions.dblink_connect('race_first', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_connect('race_second', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_connect(
    'same_address_first', pg_temp.connection(pg_temp.race_database())
  );
  perform extensions.dblink_connect(
    'same_address_second', pg_temp.connection(pg_temp.race_database())
  );
end
$$;

do $$
declare
  first_pid constant integer := (
    select pid from extensions.dblink('race_first', 'select pg_backend_pid()') as t (pid integer)
  );
  second_pid constant integer := (
    select pid from extensions.dblink('race_second', 'select pg_backend_pid()') as t (pid integer)
  );
begin
  -- The first sign-up, in one transaction: record it, which takes the sign-ups' lock, wait until
  -- the second is waiting for a lock (giving up after 10 seconds), commit.
  perform extensions.dblink_send_query('race_first', format($sql$
    do $first$
    begin
      perform public.record_volunteer_signup(repeat('a', 64), repeat('1', 64), 20, 20, 1);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %1$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %1$s and not granted) then
        raise exception 'the second sign-up never waited for the first';
      end if;
    end
    $first$
  $sql$, second_pid));

  -- Send the second once the first holds the lock.
  for attempt in 1..1000 loop
    exit when exists (
      select from pg_locks where pid = first_pid and locktype = 'advisory' and granted
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query('race_second', 'select public.second_signup()');
end
$$;

-- The first sign-up's result comes first: it commits once the second is waiting for its lock.

select is(
  (select status from extensions.dblink_get_result('race_first', false) as t (status text)),
  'DO',
  'the first sign-up is recorded and commits while the second waits for its lock'
);

select is(
  (select outcome from extensions.dblink_get_result('race_second', false) as t (outcome text)),
  'OB503',
  'the second sign-up, from other addresses and sent before the first committed, counts it once '
    || 'it has the lock: past the site''s limit, it''s refused'
);

select is(
  (
    select signups
    from extensions.dblink(
      'race_setup', 'select count(*)::integer from public.volunteer_signups'
    ) as t (signups integer)
  ),
  1,
  'one sign-up is recorded under a limit of one, not two'
);

-- The same race from one email address on two networks, under the address's limit of one a day.

do $$
declare
  first_pid constant integer := (
    select pid
    from extensions.dblink('same_address_first', 'select pg_backend_pid()') as t (pid integer)
  );
  second_pid constant integer := (
    select pid
    from extensions.dblink('same_address_second', 'select pg_backend_pid()') as t (pid integer)
  );
begin
  perform extensions.dblink_send_query('same_address_first', format($sql$
    do $first$
    begin
      perform public.record_volunteer_signup(repeat('c', 64), repeat('3', 64), 1, 20, 20);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %1$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %1$s and not granted) then
        raise exception 'the second sign-up never waited for the first';
      end if;
    end
    $first$
  $sql$, second_pid));

  for attempt in 1..1000 loop
    exit when exists (
      select from pg_locks where pid = first_pid and locktype = 'advisory' and granted
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query(
    'same_address_second', 'select public.same_address_signup()'
  );
end
$$;

select is(
  (
    select status
    from extensions.dblink_get_result('same_address_first', false) as t (status text)
  ),
  'DO',
  'from one email address: the first sign-up is recorded and commits while the second waits for '
    || 'its lock'
);

select is(
  (
    select outcome
    from extensions.dblink_get_result('same_address_second', false) as t (outcome text)
  ),
  'OB501',
  'the second, from the same email address on another network and sent before the first '
    || 'committed, counts it once it has the lock: past the address''s limit, it''s refused'
);

select is(
  (
    select signups
    from extensions.dblink(
      'race_setup',
      $sql$ select count(*)::integer from public.volunteer_signups
        where email_hash = repeat('c', 64) $sql$
    ) as t (signups integer)
  ),
  1,
  'one sign-up is recorded for the email address under its limit of one, so the coordinator gets '
    || 'one email'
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
