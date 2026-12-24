-- The pace of member gig submissions (decision 0003, backlog N-3) and of the events venue directors
-- send (decision 0030, backlog V-4): gig_submissions and record_gig_submission(), in
-- supabase/migrations/20261130160000_gig_submissions.sql and
-- 20261221232000_venue_event_submissions.sql. Server code records the gigs with the service role,
-- so the behaviour tests run as it.
--
-- The test members are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-8a10-; the last two digits name them below. The limits below are 30 seconds
-- between a member's gigs and 3 gigs a day, unless a test says otherwise.
begin;
select plan(41);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-8a10-000000000001', 'test.gigs-01@example.com'),
  ('00000000-0000-4000-8a10-000000000002', 'test.gigs-02@example.com'),
  ('00000000-0000-4000-8a10-000000000003', 'test.gigs-03@example.com'),
  ('00000000-0000-4000-8a10-000000000004', 'test.gigs-04@example.com'),
  ('00000000-0000-4000-8a10-000000000005', 'test.gigs-05@example.com'),
  ('00000000-0000-4000-8a10-000000000006', 'test.gigs-06@example.com'),
  ('00000000-0000-4000-8a10-000000000007', 'test.gigs-07@example.com'),
  ('00000000-0000-4000-8a10-000000000008', 'test.gigs-08@example.com');

-- The counts of all rows below start from none. A database that people sent gigs on holds some
-- for a day; the rollback at the end brings them back.
delete from public.gig_submissions;

-- Records a gig from member 06 and says whether the id that came back is the new row's. The call
-- is in the declarations and the check in the body: one statement can't see the row its own call
-- inserted.
create function pg_temp.returns_its_row_id() returns boolean
language plpgsql
as $$
declare
  recorded constant bigint :=
    public.record_gig_submission('00000000-0000-4000-8a10-000000000006', 0, 1000);
begin
  return exists (
    select 1 from public.gig_submissions
    where id = recorded and profile_id = '00000000-0000-4000-8a10-000000000006'
  );
end;
$$;

-- Who can reach the table and the function. The behaviour tests below cover what they do.

select policies_are(
  'public', 'gig_submissions', array[]::name[],
  'gig_submissions has no policies: only the service role, which bypasses row level security, '
    || 'reads and writes it'
);

select table_privs_are(
  'public', 'gig_submissions', 'anon', array[]::text[],
  'visitors have no privileges on gig_submissions'
);

select table_privs_are(
  'public', 'gig_submissions', 'authenticated', array[]::text[],
  'members have no privileges on gig_submissions'
);

select function_privs_are(
  'public', 'record_gig_submission', array['uuid', 'integer', 'integer', 'text'], 'anon',
  array[]::text[],
  'visitors can''t call record_gig_submission'
);

select function_privs_are(
  'public', 'record_gig_submission', array['uuid', 'integer', 'integer', 'text'], 'authenticated',
  array[]::text[],
  'members can''t call record_gig_submission'
);

select function_privs_are(
  'public', 'record_gig_submission', array['uuid', 'integer', 'integer', 'text'], 'service_role',
  array['EXECUTE'],
  'the service role can call record_gig_submission'
);

-- Member 01 sends a gig, as the website records it.

set local role service_role;

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000001', 30, 3),
  null,
  'a member''s first gig is recorded, and its id comes back'
);

select results_eq(
  $$ select profile_id, submitted_at = now(), venue_id from public.gig_submissions $$,
  $$ values ('00000000-0000-4000-8a10-000000000001'::uuid, true, null::text) $$,
  'the record holds who sent the gig and when: nothing of the gig itself, and no venue, since '
    || 'they didn''t send it as a venue''s director'
);

-- Visitors and members can't record gigs, so they can't get round the limits, and can't see who
-- sent gigs: member 02 can't read member 01's row.

reset role;
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000001', 0, 1000) $$,
  '42501', null,
  'a visitor can''t call the function that records gigs'
);

select throws_ok(
  $$ select 1 from public.gig_submissions $$,
  '42501', null,
  'a visitor can''t read who sent gigs'
);

reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a10-000000000002", "role": "authenticated"}';

select throws_ok(
  $$ select 1 from public.gig_submissions $$,
  '42501', null,
  'a member can''t read who sent gigs, so not another member''s'
);

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000002', 0, 1000) $$,
  '42501', null,
  'a member can''t call the function that records gigs, even for themselves'
);

select throws_ok(
  $$
    select public.record_gig_submission(
      '00000000-0000-4000-8a10-000000000002', 0, 1000, 'venue-riverside'
    )
  $$,
  '42501', null,
  'nor as a venue''s director'
);

select throws_ok(
  $$
    insert into public.gig_submissions (profile_id, submitted_at)
    values ('00000000-0000-4000-8a10-000000000002', now() - interval '2 days')
  $$,
  '42501', null,
  'a member can''t write a row of their own'
);

select throws_ok(
  $$ delete from public.gig_submissions $$,
  '42501', null,
  'a member can''t delete rows, so not to clear their own count'
);

reset role;
set local role service_role;

-- 30 seconds between a member's gigs.

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000001', 30, 3) $$,
  'OB401', null,
  'a second gig from the same member right after the first is refused'
);

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000002', 30, 3),
  null,
  'another member''s gig at the same moment is recorded: each member has their own pace'
);

select is(
  (select count(*)::integer from public.gig_submissions),
  2,
  'a refused gig adds no row'
);

insert into public.gig_submissions (profile_id, submitted_at)
values
  ('00000000-0000-4000-8a10-000000000003', now() - interval '29 seconds'),
  ('00000000-0000-4000-8a10-000000000004', now() - interval '30 seconds');

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000003', 30, 3) $$,
  'OB401', null,
  'a gig 29 seconds after the member''s last is refused'
);

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000003', 20, 3),
  null,
  'under a 20-second spacing, the same gig is recorded'
);

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000004', 30, 3),
  null,
  'a gig 30 seconds after the member''s last is recorded'
);

-- 3 gigs a day: member 05 sent three in the last day, the first almost a day ago.

insert into public.gig_submissions (profile_id, submitted_at)
values
  ('00000000-0000-4000-8a10-000000000005', now() - interval '23 hours 59 minutes'),
  ('00000000-0000-4000-8a10-000000000005', now() - interval '3 hours'),
  ('00000000-0000-4000-8a10-000000000005', now() - interval '1 hour');

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000005', 30, 3) $$,
  'OB402', null,
  'past the day''s limit, a member''s gig is refused, however far apart their gigs were'
);

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000005', 30, 4),
  null,
  'under a higher limit, the same gig is recorded'
);

-- Gigs from a day ago or more don't count, and go: member 06's three are a day old, and so is one
-- of member 01's, which goes too when member 06 sends a gig.

insert into public.gig_submissions (profile_id, submitted_at)
values
  ('00000000-0000-4000-8a10-000000000006', now() - interval '1 day'),
  ('00000000-0000-4000-8a10-000000000006', now() - interval '1 day 1 minute'),
  ('00000000-0000-4000-8a10-000000000006', now() - interval '3 days'),
  ('00000000-0000-4000-8a10-000000000001', now() - interval '2 days');

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000006', 30, 1),
  null,
  'gigs from a day ago or more don''t count against the day''s limit'
);

select is(
  (
    select count(*)::integer from public.gig_submissions
    where submitted_at <= now() - interval '1 day'
  ),
  0,
  'recording a gig deletes every row from a day ago or more, whoever sent it'
);

select is(
  (select count(*)::integer from public.gig_submissions),
  11,
  'the last day''s rows stay'
);

-- A venue's director (backlog V-4): their events at a venue are counted for that venue, apart from
-- their own gigs. Member 07 sent two events as the Riverside's director, one as the Attic's and
-- three gigs of their own, all more than 30 seconds ago.

insert into public.gig_submissions (profile_id, submitted_at, venue_id)
values
  ('00000000-0000-4000-8a10-000000000007', now() - interval '6 hours', 'venue-riverside'),
  ('00000000-0000-4000-8a10-000000000007', now() - interval '5 hours', 'venue-riverside'),
  ('00000000-0000-4000-8a10-000000000007', now() - interval '4 hours', 'venue-attic'),
  ('00000000-0000-4000-8a10-000000000007', now() - interval '3 hours', null),
  ('00000000-0000-4000-8a10-000000000007', now() - interval '2 hours', null),
  ('00000000-0000-4000-8a10-000000000007', now() - interval '1 hour', null);

select throws_ok(
  $$
    select public.record_gig_submission(
      '00000000-0000-4000-8a10-000000000007', 30, 2, 'venue-riverside'
    )
  $$,
  'OB402', null,
  'past the day''s limit at their venue, a director''s event is refused'
);

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000007', 30, 3) $$,
  'OB402', null,
  'and past the day''s limit for a member''s own gigs, so is their gig'
);

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000007', 30, 3, 'venue-riverside'),
  null,
  'neither their own gigs nor their events at another venue count against the venue''s limit'
);

select results_eq(
  $$
    select venue_id, count(*)::integer from public.gig_submissions
    where profile_id = '00000000-0000-4000-8a10-000000000007'
    group by venue_id order by venue_id nulls last
  $$,
  $$ values ('venue-attic', 1), ('venue-riverside', 3), (null, 3) $$,
  'the event is recorded for the venue whose director sent it'
);

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000007', 30, 1000) $$,
  'OB401', null,
  'the member''s own gig right after that event is too soon: the spacing holds for both'
);

select throws_ok(
  $$
    select public.record_gig_submission(
      '00000000-0000-4000-8a10-000000000007', 30, 1000, 'venue-attic'
    )
  $$,
  'OB401', null,
  'and so is an event at another venue they direct'
);

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000007', 0, 4),
  null,
  'their events at the venues they direct don''t count against the limit on their own gigs'
);

select isnt(
  public.record_gig_submission('00000000-0000-4000-8a10-000000000008', 30, 1, 'venue-riverside'),
  null,
  'nor do another director''s events at the same venue count against theirs'
);

-- The database holds venue ids as venue_directors does: published ones, which have no dot.

select throws_ok(
  $$
    select public.record_gig_submission(
      '00000000-0000-4000-8a10-000000000008', 0, 1000, 'drafts.venue-riverside'
    )
  $$,
  '23514', null,
  'a draft''s id isn''t a venue''s'
);

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000008', 0, 1000, '') $$,
  '23514', null,
  'an empty id isn''t either, so it can''t pass for a member''s own gig'
);

-- One gig at a time: recording holds a lock until the transaction ends.

select ok(
  exists (
    select 1
    from pg_locks
    where locktype = 'advisory'
      and pid = pg_backend_pid()
      and granted
      and objsubid = 1
      and (classid::bigint << 32) | objid::bigint = hashtextextended('gig_submissions', 0)
  ),
  'recording a gig takes the gigs'' lock until the transaction ends'
);

-- The website takes back a gig it couldn't save by the id that came back.

select ok(
  pg_temp.returns_its_row_id(),
  'the id that comes back is the new row''s'
);

-- Rows belong to members.

select throws_ok(
  $$ select public.record_gig_submission('00000000-0000-4000-8a10-000000000099', 30, 3) $$,
  '23503', null,
  'a gig from an id that isn''t a member is refused'
);

reset role;
delete from auth.users where id = '00000000-0000-4000-8a10-000000000005';

select is(
  (
    select count(*)::integer from public.gig_submissions
    where profile_id = '00000000-0000-4000-8a10-000000000005'
  ),
  0,
  'deleting a member deletes their rows'
);

-- There's one function to record a gig with, so no call can reach an older one with other rules.

select is(
  (
    select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'record_gig_submission'
  ),
  1,
  'there is one record_gig_submission'
);

select * from finish();
rollback;
