-- The record of sign-in address changes (op-0vy.31): the trigger that moves profiles.email when a
-- member's address changes in Supabase Auth also records the address before and after, for server
-- code to read with the service role. Nobody else reads it, and nobody writes it through the Data
-- API. The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-89f0- (the other test files use 8900- to 89e0-, the fixtures 8100- to 8300-).
--
-- To act as someone, a test switches to a Data API role and, for a signed-in user, sets the JWT
-- claims, as the Data API does for a request. postgres runs the setup and the checks between, and
-- bypasses row level security.
begin;
select plan(25);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-89f0-000000000001', 'test.address-change.member@example.com'),
  ('00000000-0000-4000-89f0-000000000002', 'test.address-change.other@example.com'),
  ('00000000-0000-4000-89f0-000000000003', 'test.address-change.admin@example.com'),
  ('00000000-0000-4000-89f0-000000000004', 'test.address-change.no-profile@example.com');

insert into public.user_roles (profile_id, role)
values ('00000000-0000-4000-89f0-000000000003', 'admin');

-- Who can reach the record

select policies_are(
  'public', 'email_address_changes', array[]::text[],
  'email_address_changes has no policies, so row level security shows its rows to nobody but the '
    || 'service role'
);

select table_privs_are(
  'public', 'email_address_changes', 'anon', array[]::text[],
  'visitors have no privileges on the record'
);

select table_privs_are(
  'public', 'email_address_changes', 'authenticated', array[]::text[],
  'signed-in users, staff included, have no privileges on the record'
);

select table_privs_are(
  'public', 'email_address_changes', 'service_role', array['SELECT'],
  'server code with the service role may only read the record'
);

select is(
  (
    select p.prosecdef and n.nspname = 'private'
      and p.proconfig @> array['search_path=""']
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'sync_profile_email'
  ),
  true,
  'the trigger function is still SECURITY DEFINER in private, with an empty search_path'
);

select is(
  has_function_privilege('anon', 'private.sync_profile_email()', 'EXECUTE'),
  false,
  'visitors still can''t call the trigger function'
);

select is(
  has_function_privilege('authenticated', 'private.sync_profile_email()', 'EXECUTE'),
  false,
  'signed-in users still can''t call the trigger function'
);

-- The trigger records each change of address

update auth.users set email = 'test.address-change.member.new@example.com'
where id = '00000000-0000-4000-89f0-000000000001';

select results_eq(
  $$
    select profile_id::text, old_email, new_email
    from public.email_address_changes
    where profile_id = '00000000-0000-4000-89f0-000000000001'
    order by id
  $$,
  $$
    values (
      '00000000-0000-4000-89f0-000000000001',
      'test.address-change.member@example.com',
      'test.address-change.member.new@example.com'
    )
  $$,
  'a change of address is recorded, with the address before and after'
);

select is(
  (select email from public.profiles where id = '00000000-0000-4000-89f0-000000000001'),
  'test.address-change.member.new@example.com',
  'the profile follows the new address, as before'
);

select is(
  (
    select count(*)::int from public.email_address_changes
    where profile_id = '00000000-0000-4000-89f0-000000000001' and changed_at = now()
  ),
  1,
  'the change is recorded at the time it was made'
);

update auth.users set email = 'test.address-change.member.third@example.com'
where id = '00000000-0000-4000-89f0-000000000001';

select results_eq(
  $$
    select old_email, new_email
    from public.email_address_changes
    where profile_id = '00000000-0000-4000-89f0-000000000001'
    order by id
  $$,
  $$
    values
      ('test.address-change.member@example.com', 'test.address-change.member.new@example.com'),
      ('test.address-change.member.new@example.com', 'test.address-change.member.third@example.com')
  $$,
  'a second change adds its own record and keeps the first'
);

update auth.users set raw_user_meta_data = '{"first_name": "Test"}'
where id = '00000000-0000-4000-89f0-000000000002';
update auth.users set email = 'test.address-change.other@example.com'
where id = '00000000-0000-4000-89f0-000000000002';

select is_empty(
  $$
    select 1 from public.email_address_changes
    where profile_id = '00000000-0000-4000-89f0-000000000002'
  $$,
  'an update that keeps the address records nothing'
);

delete from public.profiles where id = '00000000-0000-4000-89f0-000000000004';

select lives_ok(
  $$
    update auth.users set email = 'test.address-change.no-profile.new@example.com'
    where id = '00000000-0000-4000-89f0-000000000004'
  $$,
  'an account without a profile can still change its address'
);

select is_empty(
  $$
    select 1 from public.email_address_changes
    where old_email = 'test.address-change.no-profile@example.com'
  $$,
  'and nothing is recorded for it'
);

-- A member

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89f0-000000000001", "role": "authenticated"}';

select throws_ok(
  $$ select 1 from public.email_address_changes $$,
  '42501', null,
  'a member can''t read the record, not even their own changes'
);

select throws_ok(
  $$
    insert into public.email_address_changes (profile_id, old_email, new_email)
    values ('00000000-0000-4000-89f0-000000000001', 'forged@example.com', 'forged.new@example.com')
  $$,
  '42501', null,
  'a member can''t add a record'
);

select throws_ok(
  $$ update public.email_address_changes set old_email = 'forged@example.com' $$,
  '42501', null,
  'a member can''t change the record'
);

select throws_ok(
  $$ delete from public.email_address_changes $$,
  '42501', null,
  'a member can''t remove from the record'
);

-- An administrator

reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-89f0-000000000003", "role": "authenticated"}';

select throws_ok(
  $$ select 1 from public.email_address_changes $$,
  '42501', null,
  'an administrator can''t read the record either'
);

-- A visitor

reset role;
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';

select throws_ok(
  $$ select 1 from public.email_address_changes $$,
  '42501', null,
  'a visitor can''t read the record'
);

-- Server code with the service role

reset role;
set local role service_role;
set local request.jwt.claims to '{"role": "service_role"}';

select results_eq(
  $$
    select old_email, new_email
    from public.email_address_changes
    where profile_id = '00000000-0000-4000-89f0-000000000001'
    order by id
  $$,
  $$
    values
      ('test.address-change.member@example.com', 'test.address-change.member.new@example.com'),
      ('test.address-change.member.new@example.com', 'test.address-change.member.third@example.com')
  $$,
  'server code reads the record'
);

select throws_ok(
  $$
    insert into public.email_address_changes (profile_id, old_email, new_email)
    values ('00000000-0000-4000-89f0-000000000002', 'forged@example.com', 'forged.new@example.com')
  $$,
  '42501', null,
  'server code can''t add a record: only the trigger writes it'
);

select throws_ok(
  $$ update public.email_address_changes set old_email = 'forged@example.com' $$,
  '42501', null,
  'server code can''t change the record'
);

select throws_ok(
  $$ delete from public.email_address_changes $$,
  '42501', null,
  'server code can''t remove from the record'
);

-- Deleting the account

reset role;
delete from auth.users where id = '00000000-0000-4000-89f0-000000000001';

select is_empty(
  $$
    select 1 from public.email_address_changes
    where profile_id = '00000000-0000-4000-89f0-000000000001'
  $$,
  'deleting a member''s account deletes their record'
);

select * from finish();
rollback;
