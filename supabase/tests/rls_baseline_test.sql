-- Guards for everything in the public schema, which the Data API exposes. A table without row
-- level security, a view that skips it, or a relation that can't have it (a materialized view or
-- a foreign table) lets anyone with the public API key read every row. A SECURITY DEFINER
-- function there can do the same, and so can a function whose SET clause switches role: anyone
-- with that key can call it, and it skips row level security. These cover future tables and
-- functions automatically; each table's own policies still need their own tests. The next two
-- pin what the security review (docs/security-review.md) checked: the tables in public, and every
-- privilege visitors (anon) and signed-in members (authenticated) hold there. The last two are
-- about the website's server code (service_role): what it can do with each table, and that a new
-- table is out of its reach until a migration grants it, here as in production.
begin;
select plan(9);

select is_empty(
  $$
    select c.oid::regclass::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  $$,
  'every table in public has row level security enabled'
);

-- Views run with their owner's rights unless security_invoker is on, which bypasses RLS.
select is_empty(
  $$
    select c.oid::regclass::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'v'
      and not exists (
        select 1
        from unnest(c.reloptions) as opt
        where split_part(opt, '=', 1) = 'security_invoker' and split_part(opt, '=', 2)::boolean
      )
  $$,
  'every view in public has security_invoker on, so row level security applies'
);

-- Postgres can't put row level security or security_invoker on materialized views or foreign
-- tables, so a grant to anon or authenticated shows every row. Supabase's database linter flags
-- them as materialized_view_in_api and foreign_table_in_api.
select is_empty(
  $$
    select c.oid::regclass::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('m', 'f')
  $$,
  'public has no materialized views or foreign tables, which row level security cannot cover: '
    || 'put each in a schema the API does not expose, or replace it with a security_invoker view '
    || 'or a function that checks the caller'
);

-- PostgREST serves every function in public at /rest/v1/rpc/<name>. A SECURITY DEFINER function
-- runs as its owner, postgres for anything a migration creates, and row level security doesn't
-- apply to postgres (it owns the tables and has BYPASSRLS). Postgres lets everyone execute a new
-- function until a migration revokes that. This checks the schema, not the grants: a later grant
-- can undo a revoke, but it can't expose a schema the API doesn't serve. Trigger functions are left
-- out: Postgres runs them only as triggers, so the API can't call them. Supabase's database linter
-- has a version that goes by the grants: anon_ and
-- authenticated_security_definer_function_executable.
select is_empty(
  $$
    select p.oid::regprocedure::text
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
  $$,
  'public has no SECURITY DEFINER functions apart from trigger functions, since anyone with the '
    || 'public API key could call them and they skip row level security: move each to a schema '
    || 'the API does not expose, such as private, or make it SECURITY INVOKER'
);

-- A SECURITY INVOKER function skips row level security too if its SET clause switches role, as in
-- set role = 'service_role'. Postgres applies the setting for the call and checks only that the
-- session user may switch to that role. The API's session user is authenticator, which may switch
-- to service_role, and service_role has BYPASSRLS. Postgres refuses the setting only in SECURITY
-- DEFINER functions, which the test above catches, and session_authorization needs a superuser
-- session, which authenticator isn't. Any role setting counts: no function in public needs one.
-- A function body can switch role too (set local role, set_config('role', ...)), and no catalog
-- check sees every form of that, so review function bodies by hand. Trigger functions are left
-- out, as above.
select is_empty(
  $$
    select p.oid::regprocedure::text
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
      and exists (
        select 1
        from unnest(p.proconfig) as setting
        where split_part(setting, '=', 1) = 'role'
      )
  $$,
  'public has no functions whose SET clause switches role, apart from trigger functions, since '
    || 'anyone with the public API key could call them and run as service_role, which skips row '
    || 'level security: drop the role setting, or move the function to a schema the API does not '
    || 'expose, such as private'
);

-- The tables in public, each with the test file that pins its privileges and policies and shows
-- that a member can't read or change another member's rows (the file is named beside each). A new
-- table fails this until it's added here, with its own tests: row level security with no policies
-- shows its rows to nobody but the service role, but one permissive policy can show them all.
select set_eq(
  $$
    select c.relname::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  $$,
  array[
    'artist_listings', -- artist_listings_test.sql
    'email_address_changes', -- email_address_changes_test.sql
    'gig_sender_removals', -- former_member_deletion_test.sql
    'gig_submissions', -- gig_submissions_test.sql
    'listing_messages', -- listing_messages_test.sql
    'listing_photo_deletions', -- listing_deletion_test.sql
    'listing_reminders', -- listing_expiry_test.sql
    'listings', -- listings_test.sql
    'mailerlite_subscribers', -- mailerlite_subscribers_test.sql
    'member_files', -- member_files_test.sql
    'membership_emails', -- membership_emails_test.sql
    'newsletter_signups', -- newsletter_signups_test.sql
    'payments', -- payments_test.sql
    'profiles', -- profiles_test.sql
    'user_roles', -- user_roles_test.sql
    'venue_directors', -- venue_directors_test.sql
    'volunteer_signups', -- volunteer_signups_test.sql
    'zeffy_events', -- payments_test.sql
    'zeffy_level_mapping_changes', -- zeffy_level_mapping_changes_test.sql
    'zeffy_level_mappings', -- zeffy_level_mappings_test.sql
    'zeffy_reconciliations' -- zeffy_reconciliations_test.sql
  ],
  'every table in public is one with its own tests: add a new table here, beside its test file'
);

-- Everything visitors and signed-in members can do with the Data API before row level security
-- has its say: privileges on whole tables, on single columns, and functions they can call.
-- has_table_privilege() and its kin count grants to PUBLIC and inherited ones too. A new table
-- still gives anon and authenticated TRUNCATE, REFERENCES, TRIGGER and MAINTAIN, and a new function
-- gives everyone EXECUTE, until a migration revokes them, so a missed revoke fails here. A grant a
-- new feature needs goes in this list in the same change, where a reviewer sees it.
select set_eq(
  $$
    with roles(role) as (values ('anon'), ('authenticated')),
    tables as (
      select c.oid, c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
    ),
    table_privileges(privilege) as (
      values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'),
        ('TRIGGER'), ('MAINTAIN')
    ),
    column_privileges(privilege) as (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES'))
    select format('%s %s %s', r.role, p.privilege, t.relname)
    from roles r
    cross join tables t
    cross join table_privileges p
    where has_table_privilege(r.role, t.oid, p.privilege)
    union all
    select format('%s %s %s (%s)', r.role, p.privilege, t.relname,
      string_agg(a.attname, ', ' order by a.attname))
    from roles r
    cross join tables t
    cross join column_privileges p
    join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
    where not has_table_privilege(r.role, t.oid, p.privilege)
      and has_column_privilege(r.role, t.oid, a.attnum, p.privilege)
    group by r.role, p.privilege, t.relname
    union all
    select format('%s EXECUTE %s', r.role, f.oid::regprocedure)
    from roles r
    cross join pg_proc f
    join pg_namespace n on n.oid = f.pronamespace
    where n.nspname = 'public' and has_function_privilege(r.role, f.oid, 'EXECUTE')
  $$,
  array[
    'anon SELECT artist_listings (act_name, contact_email, contact_phone, id, photo_path, '
      || 'social_links, website)',
    'authenticated SELECT artist_listings (act_name, contact_email, contact_phone, hidden_at, id, '
      || 'opted_out, photo_path, profile_id, social_links, website)',
    'authenticated INSERT artist_listings (act_name, contact_email, contact_phone, opted_out, '
      || 'photo_path, social_links, website)',
    'authenticated UPDATE artist_listings (act_name, contact_email, contact_phone, hidden_at, '
      || 'opted_out, photo_path, social_links, website)',
    'anon SELECT listings',
    'authenticated SELECT listings',
    'authenticated INSERT listings (body, category, contact_pref, photo_paths, price, title)',
    'authenticated UPDATE listings (body, category, contact_pref, photo_paths, price, '
      || 'reject_reason, status, title)',
    'authenticated DELETE listings',
    'authenticated SELECT member_files',
    'authenticated INSERT member_files',
    'authenticated DELETE member_files',
    'authenticated SELECT payments',
    'authenticated UPDATE payments (review_outcome, reviewed_at, reviewed_by)',
    'authenticated SELECT profiles',
    'authenticated UPDATE profiles (first_name, last_name, phone)',
    'authenticated SELECT user_roles',
    'authenticated INSERT user_roles',
    'authenticated DELETE user_roles',
    'authenticated SELECT venue_directors',
    'authenticated INSERT venue_directors (profile_id, venue_id)',
    'authenticated DELETE venue_directors',
    'authenticated SELECT zeffy_level_mapping_changes',
    'authenticated SELECT zeffy_level_mappings',
    'authenticated INSERT zeffy_level_mappings',
    'authenticated UPDATE zeffy_level_mappings',
    'authenticated DELETE zeffy_level_mappings'
  ],
  'visitors and signed-in members hold exactly the privileges in public that the security '
    || 'review checked: list a new grant here, beside the tests of the policies that limit it'
);

-- What the website's server code can do with each table. It reaches the database as service_role,
-- which skips row level security, so these grants are all that limits it, and without one a table
-- is out of its reach ("permission denied for table"). The functions it calls in public need them
-- too: they run with its rights. Grant what the code uses, and list it here in the same change.
-- TRUNCATE and the other privileges the Data API can't use are left out.
select set_eq(
  $$
    with tables as (
      select c.oid, c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
    )
    select format('%s: %s', t.relname, string_agg(p.privilege, ', ' order by p.position))
    from tables t
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
      with ordinality as p(privilege, position)
    where has_table_privilege('service_role', t.oid, p.privilege)
    group by t.relname
    union all
    select format('%s: %s (%s)', t.relname, p.privilege,
      string_agg(a.attname, ', ' order by a.attname))
    from tables t
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE']) as p(privilege)
    join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
    where not has_table_privilege('service_role', t.oid, p.privilege)
      and has_column_privilege('service_role', t.oid, a.attnum, p.privilege)
    group by t.relname, p.privilege
  $$,
  array[
    'artist_listings: SELECT (opted_out, opted_out_as_of, profile_id)',
    'artist_listings: INSERT (opted_out, opted_out_as_of, profile_id)',
    'artist_listings: UPDATE (opted_out, opted_out_as_of)',
    'email_address_changes: SELECT',
    'gig_sender_removals: SELECT, INSERT, DELETE',
    'gig_submissions: SELECT, INSERT, DELETE',
    'listing_messages: SELECT, INSERT, DELETE',
    'listing_photo_deletions: SELECT, INSERT, UPDATE, DELETE',
    'listing_reminders: SELECT, INSERT, UPDATE, DELETE',
    'listings: SELECT, DELETE',
    'listings: UPDATE (approved_at, expires_at, status)',
    'mailerlite_subscribers: SELECT, INSERT, UPDATE, DELETE',
    'membership_emails: SELECT, INSERT, UPDATE, DELETE',
    'newsletter_signups: SELECT, INSERT, DELETE',
    'payments: SELECT, INSERT, UPDATE, DELETE',
    'profiles: SELECT',
    'profiles: UPDATE (auto_renew, expires_at, first_name, joined_at, last_name, level, phone, '
      || 'status)',
    'user_roles: SELECT',
    'volunteer_signups: SELECT, INSERT, DELETE',
    'zeffy_events: SELECT, INSERT, UPDATE, DELETE',
    'zeffy_level_mappings: SELECT',
    'zeffy_reconciliations: SELECT, INSERT, UPDATE, DELETE'
  ],
  'the website''s server code holds exactly the privileges on tables in public that it uses'
);

-- In a Supabase project made since May 30, 2026 the API's roles can't use a new table, sequence or
-- function in public until it's granted, so in production a migration that forgets a grant breaks
-- the feature. A database that lets them, as local ones used to, hides that from every other test
-- (op-nbj21). auto_expose_new_tables in supabase/config.jsonc keeps it off. EXECUTE for everyone is
-- Postgres's own default, so revoke that first, as the migrations do.
create table public.new_table (id bigint generated always as identity);
create function public.new_function() returns integer language sql as 'select 1';
revoke all on function public.new_function() from public;

select is_empty(
  $$
    select r.role
    from unnest(array['anon', 'authenticated', 'service_role']) as r(role)
    where has_table_privilege(r.role, 'public.new_table', 'SELECT, INSERT, UPDATE, DELETE')
      or has_sequence_privilege(r.role, 'public.new_table_id_seq', 'USAGE, SELECT')
      or has_function_privilege(r.role, 'public.new_function()', 'EXECUTE')
  $$,
  'a new table, sequence or function in public is out of the API roles'' reach until it is granted, '
    || 'as in production: if this fails, run supabase db reset'
);

select * from finish();
rollback;
