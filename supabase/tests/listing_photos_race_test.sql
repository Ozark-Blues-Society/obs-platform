-- Two listings sent at the same moment can't both show one photo: the race the lock in
-- private.pin_listing_photos() (supabase/migrations/20261230080000_three_listing_photos.sql) is
-- there for (decision 0041, item 7). A photo is deleted with its listing, so the other listing
-- would lose it. listings_test.sql shows that a photo goes with one listing; this shows the lock is
-- taken before that's checked, so a listing being added counts against the next one.
--
-- pgTAP runs in one session, and the race needs two, so this test runs it through dblink between
-- two more sessions, in a throwaway database on the same server, as listing_messages_race_test.sql
-- does. One member sends two listings with the same photo:
--   - the first is added, then its transaction stays open until the second is waiting for a lock,
--     and commits;
--   - the second starts while the first is still open, so if it looked for other listings before
--     taking the lock, it would find none yet and be added too.
-- Each waits for the other's lock, not for a set time, so the race happens the same way on every
-- run.
--
-- The throwaway database gets a copy of the real function and its trigger, taken from this
-- database's catalog, and listings and storage.objects tables with the columns they use. So the
-- race never touches this database's listings, and other test runs on the same stack don't see it.
-- It's dropped at the end; one left by an aborted run is dropped by the next run.
begin;
select plan(3);

create extension if not exists dblink with schema extensions;

-- The throwaway database, named after this session.
create function pg_temp.race_database() returns text
language sql
as $$ select 'listing_photos_race_' || pg_backend_pid() $$;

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

do $$
declare
  here constant text := pg_temp.connection(current_database());
begin
  -- Throwaway databases of aborted runs: their sessions are gone.
  perform extensions.dblink_exec(here, format('drop database %I with (force)', datname))
  from pg_database
  where datname ~ '^listing_photos_race_[0-9]+$'
    and substring(datname from '[0-9]+$')::integer not in (select pid from pg_stat_activity);
  perform extensions.dblink_exec(here, format('create database %I', pg_temp.race_database()));

  perform extensions.dblink_connect('race_setup', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_exec('race_setup', $sql$
    create schema private;
    create schema storage;
    create table storage.objects (bucket_id text, name text, version text, metadata jsonb);
    insert into storage.objects values ('listing-photos', 'member/photo.jpg', 'v1', '{"size": 1000}');
    create table public.listings (
      id uuid primary key default gen_random_uuid(),
      profile_id uuid not null default '00000000-0000-4000-89a0-000000000001',
      photo_paths text[] not null,
      photo_versions text[]
    );
  $sql$);
  perform extensions.dblink_exec('race_setup', pg_get_functiondef(
    'private.pin_listing_photos()'::regprocedure
  ));
  perform extensions.dblink_exec('race_setup', (
    select pg_get_triggerdef(oid)
    from pg_trigger
    where tgrelid = 'public.listings'::regclass and tgname = 'pin_listing_photos'
  ));
  -- The second listing with the photo: 'added', or the error code that refused it.
  perform extensions.dblink_exec('race_setup', $sql$
    create function public.second_listing() returns text
    language plpgsql
    as $function$
    begin
      insert into public.listings (photo_paths) values (array['member/photo.jpg']);
      return 'added';
    exception
      when others then return sqlstate;
    end
    $function$
  $sql$);

  perform extensions.dblink_connect('race_first', pg_temp.connection(pg_temp.race_database()));
  perform extensions.dblink_connect('race_second', pg_temp.connection(pg_temp.race_database()));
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
  -- The first listing, in one transaction: add it, which takes the member's lock, wait until the
  -- second is waiting for a lock (giving up after 10 seconds), commit.
  perform extensions.dblink_send_query('race_first', format($sql$
    do $first$
    begin
      insert into public.listings (photo_paths) values (array['member/photo.jpg']);
      for attempt in 1..1000 loop
        exit when exists (select from pg_locks where pid = %1$s and not granted);
        perform pg_sleep(0.01);
      end loop;
      if not exists (select from pg_locks where pid = %1$s and not granted) then
        raise exception 'the second listing never waited for the first';
      end if;
    end
    $first$
  $sql$, second_pid));

  -- Send the second once the first has added its listing: its transaction then has an ID.
  for attempt in 1..1000 loop
    exit when exists (
      select from pg_locks
      where pid = first_pid and locktype = 'transactionid' and mode = 'ExclusiveLock' and granted
    );
    perform pg_sleep(0.01);
  end loop;
  perform extensions.dblink_send_query('race_second', 'select public.second_listing()');
end
$$;

-- The first listing's result comes first: it commits once the second is waiting for its lock.

select is(
  (select status from extensions.dblink_get_result('race_first', false) as t (status text)),
  'DO',
  'the first listing is added and commits while the second waits for its lock'
);

select is(
  (select outcome from extensions.dblink_get_result('race_second', false) as t (outcome text)),
  '23505',
  'the second listing, sent before the first committed, finds the photo on it once it has the lock: '
    || 'it''s refused'
);

select is(
  (
    select listings
    from extensions.dblink(
      'race_setup', 'select count(*)::integer from public.listings'
    ) as t (listings integer)
  ),
  1,
  'one listing shows the photo, not two'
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
