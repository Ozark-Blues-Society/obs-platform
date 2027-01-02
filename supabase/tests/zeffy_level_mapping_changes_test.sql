-- The record of changes to the Zeffy level mapping (backlog M-5): a trigger on
-- zeffy_level_mappings writes who added, changed or removed a rate, when, and the level before and
-- after; administrators read it, and nobody writes it through the Data API. The test users are
-- created here, inside the transaction. Their ids start 00000000-0000-4000-89c0- (the other test
-- files use 8900- to 89b1-, the fixtures 8100- to 8300-).
--
-- To act as someone, a test switches to the authenticated role and sets the JWT claims, as the Data
-- API does for a request. postgres runs the setup and the checks between, and bypasses row level
-- security. A statement can't see what the trigger of an earlier statement in it wrote, so each
-- change is its own statement and the checks come after.
begin;
select plan(25);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-89c0-000000000001', 'test.mapping-log.admin@example.com'),
  ('00000000-0000-4000-89c0-000000000002', 'test.mapping-log.member@example.com'),
  ('00000000-0000-4000-89c0-000000000003', 'test.mapping-log.manager@example.com');

insert into public.user_roles (profile_id, role)
values
  ('00000000-0000-4000-89c0-000000000001', 'admin'),
  ('00000000-0000-4000-89c0-000000000003', 'membership_manager');

-- Only this file's changes: the seed's come back at the rollback.
delete from public.zeffy_level_mapping_changes;

-- Who can reach the record

select policies_are(
  'public', 'zeffy_level_mapping_changes', array['Admins read the Zeffy level mapping''s changes'],
  'zeffy_level_mapping_changes has one policy, for administrators to read'
);

select table_privs_are(
  'public', 'zeffy_level_mapping_changes', 'anon', array[]::text[],
  'visitors have no privileges on the record'
);

select table_privs_are(
  'public', 'zeffy_level_mapping_changes', 'authenticated', array['SELECT'],
  'signed-in users may only select, where the policy lets them'
);

select table_privs_are(
  'public', 'zeffy_level_mapping_changes', 'service_role', array[]::text[],
  'server code with the service role has no privileges on the record'
);

select is(
  (
    select p.prosecdef and n.nspname = 'private'
      and p.proconfig @> array['search_path=""']
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'log_zeffy_level_mapping_change'
  ),
  true,
  'the trigger function is SECURITY DEFINER in private, with an empty search_path'
);

-- An administrator's changes are recorded in their name

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89c0-000000000001", "role": "authenticated"}';

insert into public.zeffy_level_mappings (campaign_id, rate_id, level)
values ('test-log-form', 'test-log-rate', 'artist');
update public.zeffy_level_mappings set level = 'sponsor'
where campaign_id = 'test-log-form' and rate_id = 'test-log-rate';
update public.zeffy_level_mappings set level = 'sponsor'
where campaign_id = 'test-log-form' and rate_id = 'test-log-rate';
delete from public.zeffy_level_mappings
where campaign_id = 'test-log-form' and rate_id = 'test-log-rate';

select results_eq(
  $$
    select changed_by::text, change, campaign_id, rate_id, old_level::text, new_level::text
    from public.zeffy_level_mapping_changes
    where rate_id = 'test-log-rate'
    order by id
  $$,
  $$
    values
      ('00000000-0000-4000-89c0-000000000001', 'added', 'test-log-form', 'test-log-rate',
        null, 'artist'),
      ('00000000-0000-4000-89c0-000000000001', 'changed', 'test-log-form', 'test-log-rate',
        'artist', 'sponsor'),
      ('00000000-0000-4000-89c0-000000000001', 'removed', 'test-log-form', 'test-log-rate',
        'sponsor', null)
  $$,
  'an administrator''s add, change and removal are each recorded in their name, with the levels '
    || '(saving the same level again records nothing)'
);

select is(
  (
    select count(*)::int from public.zeffy_level_mapping_changes
    where rate_id = 'test-log-rate' and changed_at = now()
  ),
  3,
  'each change is recorded at the time it was made'
);

insert into public.zeffy_level_mappings (campaign_id, rate_id, level)
values ('test-log-form', 'test-log-old-id', 'individual');
update public.zeffy_level_mappings set rate_id = 'test-log-new-id', level = 'artist'
where campaign_id = 'test-log-form' and rate_id = 'test-log-old-id';

select results_eq(
  $$
    select change, rate_id, old_level::text, new_level::text
    from public.zeffy_level_mapping_changes
    where rate_id in ('test-log-old-id', 'test-log-new-id')
    order by id
  $$,
  $$
    values
      ('added', 'test-log-old-id', null, 'individual'),
      ('removed', 'test-log-old-id', 'individual', null),
      ('added', 'test-log-new-id', null, 'artist')
  $$,
  'changing a mapping''s ids records the old rate removed and the new one added'
);

select throws_ok(
  $$
    insert into public.zeffy_level_mapping_changes (change, campaign_id, rate_id, new_level)
    values ('added', 'test-log-form', 'test-log-forged', 'artist')
  $$,
  '42501', null,
  'an administrator can''t add a record of their own'
);

select throws_ok(
  $$ update public.zeffy_level_mapping_changes set changed_by = null $$,
  '42501', null,
  'an administrator can''t change the record'
);

select throws_ok(
  $$ delete from public.zeffy_level_mapping_changes $$,
  '42501', null,
  'an administrator can''t remove from the record'
);

select isnt_empty(
  $$ select 1 from public.zeffy_level_mapping_changes where rate_id = 'test-log-rate' $$,
  'an administrator reads the record'
);

-- A membership manager

reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89c0-000000000003", "role": "authenticated"}';

select is_empty(
  $$ select 1 from public.zeffy_level_mapping_changes $$,
  'a membership manager reads no record'
);

select throws_ok(
  $$
    insert into public.zeffy_level_mappings (campaign_id, rate_id, level)
    values ('test-log-form', 'test-log-manager', 'artist')
  $$,
  '42501', null,
  'a membership manager can''t add a mapping'
);

select throws_ok(
  $$
    insert into public.zeffy_level_mapping_changes (change, campaign_id, rate_id, new_level)
    values ('added', 'test-log-form', 'test-log-manager', 'artist')
  $$,
  '42501', null,
  'a membership manager can''t add a record'
);

-- A member with no role

reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89c0-000000000002", "role": "authenticated"}';

select is_empty(
  $$ select 1 from public.zeffy_level_mapping_changes $$,
  'a member reads no record'
);

select throws_ok(
  $$ delete from public.zeffy_level_mapping_changes $$,
  '42501', null,
  'a member can''t remove from the record'
);

-- A visitor

reset role;
set local role anon;

select throws_ok(
  $$ select 1 from public.zeffy_level_mapping_changes $$,
  '42501', null,
  'a visitor can''t read the record'
);

-- The service role (server code) reads the mapping only: it can't change it or the record

reset role;
set local role service_role;
set local request.jwt.claims to '{"role": "service_role"}';

select throws_ok(
  $$ select 1 from public.zeffy_level_mapping_changes $$,
  '42501', null,
  'server code with the service role can''t read the record'
);

select throws_ok(
  $$ delete from public.zeffy_level_mapping_changes $$,
  '42501', null,
  'server code with the service role can''t remove from the record'
);

-- A change from outside the Data API (the seed, SQL) is recorded with nobody's name

reset role;
reset request.jwt.claims;

insert into public.zeffy_level_mappings (campaign_id, rate_id, level)
values ('test-log-form', 'test-log-sql', 'individual');

select results_eq(
  $$
    select changed_by, change, new_level::text
    from public.zeffy_level_mapping_changes
    where rate_id = 'test-log-sql'
  $$,
  $$ values (null::uuid, 'added', 'individual') $$,
  'a change made outside the Data API is recorded with no name'
);

-- What a record can hold

select throws_ok(
  $$
    insert into public.zeffy_level_mapping_changes
      (change, campaign_id, rate_id, old_level, new_level)
    values ('changed', 'test-log-form', 'test-log-bad', null, 'artist')
  $$,
  '23514', null,
  'a change names the level before and after'
);

select throws_ok(
  $$
    insert into public.zeffy_level_mapping_changes (change, campaign_id, rate_id, old_level)
    values ('renamed', 'test-log-form', 'test-log-bad', 'artist')
  $$,
  '23514', null,
  'a record is an addition, a change or a removal'
);

select throws_ok(
  $$
    insert into public.zeffy_level_mapping_changes
      (change, campaign_id, rate_id, old_level, new_level)
    values ('removed', 'test-log-form', 'test-log-bad', 'artist', 'artist')
  $$,
  '23514', null,
  'a removal has no level after it'
);

-- A deleted administrator's records stay, with no name

delete from auth.users where id = '00000000-0000-4000-89c0-000000000001';

select results_eq(
  $$
    select count(*)::int, count(changed_by)::int
    from public.zeffy_level_mapping_changes
    where rate_id = 'test-log-rate'
  $$,
  $$ values (3, 0) $$,
  'deleting an administrator keeps their records, without their name'
);

select * from finish();
rollback;
