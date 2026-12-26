-- What the website's server code may do with each table (op-nbj21).
--
-- Server code reaches the database as service_role. That role skips row level security, but it
-- still needs a grant on every table it reads or writes, also inside the functions it calls in
-- public, which run with the caller's rights. Five tables never got one: their migrations left it
-- to Supabase's default privileges, which gave the API's roles everything on a new table in public.
-- Supabase projects made since May 30, 2026 no longer have those defaults, so in production every
-- membership payment from Zeffy failed with "42501 permission denied for table profiles".
--
-- So this grants the server code what it uses on those five, and nothing else. The other tables and
-- all the functions have grants of their own already, and an identity column fills in its id
-- without one on the sequence. A database made with the old defaults also loses what they gave the
-- server code, so its rights on the tables are the same in production, in CI and on every local
-- database. What visitors (anon) and signed-in members (authenticated) can do doesn't change.

revoke all on table
  public.profiles, public.user_roles, public.listings, public.member_files, public.venue_directors
  from service_role;

-- Finding a member, and recording, renewing and ending memberships. A member's other details come
-- from the sign-up and email change triggers, which run with rights of their own.
grant select on table public.profiles to service_role;
grant update (first_name, last_name, phone, level, status, expires_at, joined_at, auto_renew)
  on table public.profiles to service_role;

-- Who to email about a new gig, and which former members hold a role and so aren't deleted.
grant select on table public.user_roles to service_role;

-- The daily job marks listings expired and later deletes them. Renewing one puts it back up.
grant select, delete on table public.listings to service_role;
grant update (status, approved_at, expires_at) on table public.listings to service_role;

-- member_files and venue_directors get nothing: the website reads and changes both as the member or
-- administrator who is signed in.

-- These five may be read, added to and deleted from, by their own migrations. Changing a row came
-- only from the old defaults, and nothing does it.
revoke update on table
  public.gig_sender_removals, public.gig_submissions, public.listing_messages,
  public.newsletter_signups, public.volunteer_signups
  from service_role;

-- From here on a new table, sequence or function in public is out of reach until its migration
-- grants it, whatever the database was made with. A new hosted project already works this way, and
-- supabase/config.jsonc (auto_expose_new_tables) does the same for a new local database.
alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke usage, select on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated, service_role;
