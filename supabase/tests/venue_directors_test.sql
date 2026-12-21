-- Venue directors (backlog V-2, decision 0030): who can read, add and remove the links between
-- members and venues in public.venue_directors. A member reads only their own links and can't add
-- or remove any, their own included; administrators read, add and remove every link; visitors get
-- nothing; nobody changes a link in place.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-8a30- (the other test files use 8900- to 8a20-, the fixtures 8100- to 8300-).
-- To act as someone, a test switches to the authenticated role and sets the JWT claims, as the Data
-- API does for a request. postgres runs the setup and the checks between, and bypasses row level
-- security.
begin;
select plan(35);

insert into auth.users (id, email)
values
  ('00000000-0000-4000-8a30-000000000001', 'test.venues.admin@example.com'),
  ('00000000-0000-4000-8a30-000000000002', 'test.venues.ada@example.com'),
  ('00000000-0000-4000-8a30-000000000003', 'test.venues.ben@example.com'),
  ('00000000-0000-4000-8a30-000000000004', 'test.venues.manager@example.com'),
  ('00000000-0000-4000-8a30-000000000005', 'test.venues.editor@example.com'),
  ('00000000-0000-4000-8a30-000000000006', 'test.venues.moderator@example.com');

insert into public.user_roles (profile_id, role)
values
  ('00000000-0000-4000-8a30-000000000001', 'admin'),
  ('00000000-0000-4000-8a30-000000000004', 'membership_manager'),
  ('00000000-0000-4000-8a30-000000000005', 'editor'),
  ('00000000-0000-4000-8a30-000000000006', 'moderator');

-- Ada directs two venues and Ben one, linked by the test administrator.
insert into public.venue_directors (profile_id, venue_id, created_by)
values
  ('00000000-0000-4000-8a30-000000000002', 'test-venue-mill',
    '00000000-0000-4000-8a30-000000000001'),
  ('00000000-0000-4000-8a30-000000000002', 'test-venue-tap',
    '00000000-0000-4000-8a30-000000000001'),
  ('00000000-0000-4000-8a30-000000000003', 'test-venue-mill',
    '00000000-0000-4000-8a30-000000000001');

-- The policies and privileges. Each policy is covered by the behaviour tests below; a new one
-- needs tests of its own.

select policies_are(
  'public', 'venue_directors',
  array[
    'Read own venue links; admins read all',
    'Admins add venue links',
    'Admins remove venue links'
  ],
  'venue_directors has only the policies tested here'
);

select table_privs_are(
  'public', 'venue_directors', 'anon', array[]::text[],
  'visitors have no privileges on venue_directors'
);

select table_privs_are(
  'public', 'venue_directors', 'authenticated', array['SELECT', 'DELETE'],
  'signed-in users may select and delete links (as the policies allow), never update them'
);

select column_privs_are(
  'public', 'venue_directors', 'profile_id', 'authenticated', array['SELECT', 'INSERT'],
  'signed-in users may insert a link''s member (as the policy allows)'
);

select column_privs_are(
  'public', 'venue_directors', 'venue_id', 'authenticated', array['SELECT', 'INSERT'],
  'and its venue'
);

select column_privs_are(
  'public', 'venue_directors', 'created_by', 'authenticated', array['SELECT'],
  'but not who added it'
);

select column_privs_are(
  'public', 'venue_directors', 'created_at', 'authenticated', array['SELECT'],
  'nor when'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000003', 'drafts.test-venue-tap')
  $$,
  '23514', null,
  'a link names a published venue, never a draft'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000003', 'versions.r1.test-venue-tap')
  $$,
  '23514', null,
  'nor a version in a release'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000002', 'test-venue-mill')
  $$,
  '23505', null,
  'a member is linked to a venue once'
);

-- A visitor

set local role anon;

select throws_ok(
  $$ select * from public.venue_directors $$,
  '42501', null,
  'a visitor can''t read any link'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000003', 'test-venue-new')
  $$,
  '42501', null,
  'or add one'
);

-- Ada, a member

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a30-000000000002", "role": "authenticated"}';

select results_eq(
  $$ select profile_id, venue_id from public.venue_directors order by venue_id $$,
  $$
    values
      ('00000000-0000-4000-8a30-000000000002'::uuid, 'test-venue-mill'),
      ('00000000-0000-4000-8a30-000000000002'::uuid, 'test-venue-tap')
  $$,
  'a member reads their own links, and no one else''s'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000002', 'test-venue-new')
  $$,
  '42501', null,
  'a member can''t link themselves to a venue'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000003', 'test-venue-new')
  $$,
  '42501', null,
  'or link anyone else'
);

select is_empty(
  $$
    delete from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000002'
    returning venue_id
  $$,
  'a member can''t remove their own link'
);

select is_empty(
  $$
    delete from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000003'
    returning venue_id
  $$,
  'or another member''s'
);

select throws_ok(
  $$
    update public.venue_directors
    set venue_id = 'test-venue-new'
    where profile_id = '00000000-0000-4000-8a30-000000000002'
  $$,
  '42501', null,
  'a member can''t move their link to another venue'
);

-- Staff without the Administrator role. A membership manager reads every profile, but no link.

set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a30-000000000004", "role": "authenticated"}';

select is_empty(
  $$ select venue_id from public.venue_directors $$,
  'a membership manager reads no one''s links'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000004', 'test-venue-new')
  $$,
  '42501', null,
  'a membership manager can''t add a link'
);

select is_empty(
  $$
    delete from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000003'
    returning venue_id
  $$,
  'or remove one'
);

set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a30-000000000005", "role": "authenticated"}';

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000005', 'test-venue-new')
  $$,
  '42501', null,
  'an editor can''t add a link'
);

select is_empty(
  $$ select venue_id from public.venue_directors $$,
  'an editor reads no one''s links'
);

set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a30-000000000006", "role": "authenticated"}';

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000006', 'test-venue-new')
  $$,
  '42501', null,
  'a moderator can''t add a link'
);

select is_empty(
  $$ select venue_id from public.venue_directors $$,
  'a moderator reads no one''s links'
);

-- An administrator

set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8a30-000000000001", "role": "authenticated"}';

select results_eq(
  $$
    select profile_id, venue_id
    from public.venue_directors
    where profile_id::text like '00000000-0000-4000-8a30-%'
    order by profile_id, venue_id
  $$,
  $$
    values
      ('00000000-0000-4000-8a30-000000000002'::uuid, 'test-venue-mill'),
      ('00000000-0000-4000-8a30-000000000002'::uuid, 'test-venue-tap'),
      ('00000000-0000-4000-8a30-000000000003'::uuid, 'test-venue-mill')
  $$,
  'an administrator reads every member''s links'
);

select lives_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id)
    values ('00000000-0000-4000-8a30-000000000003', 'test-venue-tap')
  $$,
  'an administrator links a member to a venue'
);

select results_eq(
  $$
    select created_by, created_at = now()
    from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000003' and venue_id = 'test-venue-tap'
  $$,
  $$ values ('00000000-0000-4000-8a30-000000000001'::uuid, true) $$,
  'the link records who added it, and when'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id, created_by)
    values (
      '00000000-0000-4000-8a30-000000000003', 'test-venue-new',
      '00000000-0000-4000-8a30-000000000002'
    )
  $$,
  '42501', null,
  'an administrator can''t say someone else added a link'
);

select throws_ok(
  $$
    insert into public.venue_directors (profile_id, venue_id, created_at)
    values ('00000000-0000-4000-8a30-000000000003', 'test-venue-new', now() - interval '1 year')
  $$,
  '42501', null,
  'or when it was added'
);

select throws_ok(
  $$
    update public.venue_directors
    set venue_id = 'test-venue-new'
    where profile_id = '00000000-0000-4000-8a30-000000000002' and venue_id = 'test-venue-mill'
  $$,
  '42501', null,
  'not even an administrator changes a link in place'
);

select results_eq(
  $$
    delete from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000002' and venue_id = 'test-venue-mill'
    returning venue_id
  $$,
  $$ values ('test-venue-mill') $$,
  'an administrator removes a member''s link'
);

select results_eq(
  $$
    select venue_id
    from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000002'
  $$,
  $$ values ('test-venue-tap') $$,
  'and only that one'
);

-- Accounts that are deleted. The seed's administrator remains, so the test administrator's account
-- can go.

reset role;

delete from auth.users where id = '00000000-0000-4000-8a30-000000000002';

select is_empty(
  $$
    select venue_id
    from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000002'
  $$,
  'deleting a member''s account deletes their links'
);

delete from auth.users where id = '00000000-0000-4000-8a30-000000000001';

select results_eq(
  $$
    select venue_id, created_by
    from public.venue_directors
    where profile_id = '00000000-0000-4000-8a30-000000000003'
    order by venue_id
  $$,
  $$ values ('test-venue-mill', null::uuid), ('test-venue-tap', null::uuid) $$,
  'deleting the account of the administrator who added a link keeps the link, without them'
);

select * from finish();
rollback;
