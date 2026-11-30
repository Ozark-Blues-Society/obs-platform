-- The newsletter signup box's limits (decision 0015, bead op-3ad.2): newsletter_signups and
-- record_newsletter_signup(), in supabase/migrations/20261130110000_newsletter_signups.sql. Server
-- code records the signups with the service role, so the behaviour tests run as it.
--
-- The signups are hashes: repeat('a', 64) is one email address, repeat('1', 64) one network
-- address, and so on. The limits below are 1 signup a day per email address, 2 per network address
-- and 4 for the site, unless a test says otherwise.
begin;
select plan(23);

-- The counts below start from no signups. A database that people tried the box on holds some for
-- a day; the rollback at the end brings them back.
delete from public.newsletter_signups;

-- Who can reach the table and the function. The behaviour tests below cover what they do.

select policies_are(
  'public', 'newsletter_signups', array[]::name[],
  'newsletter_signups has no policies: only the service role, which bypasses row level security, '
    || 'reads and writes it'
);

select table_privs_are(
  'public', 'newsletter_signups', 'anon', array[]::text[],
  'visitors have no privileges on newsletter_signups'
);

select table_privs_are(
  'public', 'newsletter_signups', 'authenticated', array[]::text[],
  'members have no privileges on newsletter_signups'
);

select function_privs_are(
  'public', 'record_newsletter_signup', array['text', 'text', 'integer', 'integer', 'integer'],
  'anon', array[]::text[],
  'visitors can''t call record_newsletter_signup'
);

select function_privs_are(
  'public', 'record_newsletter_signup', array['text', 'text', 'integer', 'integer', 'integer'],
  'authenticated', array[]::text[],
  'members can''t call record_newsletter_signup'
);

select function_privs_are(
  'public', 'record_newsletter_signup', array['text', 'text', 'integer', 'integer', 'integer'],
  'service_role', array['EXECUTE'],
  'the service role can call record_newsletter_signup'
);

-- Visitors and members can't record signups past the limits, or see who signed up.

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select throws_ok(
  $$ select public.record_newsletter_signup(repeat('a', 64), repeat('1', 64), 1000, 1000, 1000) $$,
  '42501', null,
  'a visitor can''t call the function that records signups'
);

reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8980-000000000002", "role": "authenticated"}';

select throws_ok(
  $$ select 1 from public.newsletter_signups $$,
  '42501', null,
  'a member can''t read who signed up'
);

reset role;
set local role service_role;

-- The limits: 1 signup a day per email address, 2 per network address, 4 for the site.

select isnt(
  public.record_newsletter_signup(repeat('a', 64), repeat('1', 64), 1, 2, 4),
  null,
  'a first signup is recorded, and its id comes back'
);

select results_eq(
  $$ select email_hash, ip_hash, signed_up_at = now() from public.newsletter_signups $$,
  $$ values (repeat('a', 64), repeat('1', 64), true) $$,
  'the record holds the time and the hashes of the two addresses: neither address itself'
);

select throws_ok(
  $$ select public.record_newsletter_signup(repeat('a', 64), repeat('2', 64), 1, 2, 4) $$,
  'OB301', null,
  'past its limit, the same email address can''t sign up again, even from another network'
);

select isnt(
  public.record_newsletter_signup(repeat('b', 64), repeat('1', 64), 1, 2, 4),
  null,
  'another email address can sign up from the same network, up to the network''s limit'
);

select throws_ok(
  $$ select public.record_newsletter_signup(repeat('c', 64), repeat('1', 64), 1, 2, 4) $$,
  'OB302', null,
  'past its limit, the same network address can''t sign up more email addresses'
);

select is(
  (select count(*)::integer from public.newsletter_signups),
  2,
  'a refused signup adds no row'
);

select isnt(
  public.record_newsletter_signup(repeat('d', 64), repeat('3', 64), 1, 2, 4),
  null,
  'another email address on another network doesn''t count against the others'' limits'
);

select isnt(
  public.record_newsletter_signup(repeat('e', 64), repeat('4', 64), 1, 2, 4),
  null,
  'the site takes signups up to its own limit'
);

select throws_ok(
  $$ select public.record_newsletter_signup(repeat('f', 64), repeat('5', 64), 1, 2, 4) $$,
  'OB303', null,
  'past its limit, the site takes no more signups, even a new email address on a new network'
);

-- Signups from more than a day ago don't count, and go. The two email addresses were refused
-- above, so they have no signup in the last day.

insert into public.newsletter_signups (email_hash, ip_hash, signed_up_at)
select
  case when minute <= 2 then repeat('f', 64) else repeat('c', 64) end,
  repeat('7', 64),
  now() - interval '1 day' - make_interval(mins => minute)
from generate_series(1, 4) as minute;

select isnt(
  public.record_newsletter_signup(repeat('f', 64), repeat('7', 64), 1, 2, 5),
  null,
  'signups from more than a day ago count against neither the email address, the network nor '
    || 'the site'
);

select is(
  (
    select count(*)::integer from public.newsletter_signups
    where signed_up_at <= now() - interval '1 day'
  ),
  0,
  'recording a signup deletes every row from more than a day ago'
);

select is(
  (select count(*)::integer from public.newsletter_signups),
  5,
  'the last day''s rows stay'
);

-- One signup at a time: recording holds a lock until the transaction ends.

select ok(
  exists (
    select 1
    from pg_locks
    where locktype = 'advisory'
      and pid = pg_backend_pid()
      and granted
      and objsubid = 1
      and (classid::bigint << 32) | objid::bigint = hashtextextended('newsletter_signups', 0)
  ),
  'recording a signup takes the signups'' lock until the transaction ends'
);

-- Only hashes go in.

select throws_ok(
  $$
    insert into public.newsletter_signups (email_hash, ip_hash)
    values ('ada.quinn@example.com', repeat('1', 64))
  $$,
  '23514', null,
  'only a hash goes in for the email address, never the address'
);

select throws_ok(
  $$
    insert into public.newsletter_signups (email_hash, ip_hash)
    values (repeat('a', 64), '203.0.113.7')
  $$,
  '23514', null,
  'only a hash goes in for the network address, never the address'
);

select * from finish();
rollback;
