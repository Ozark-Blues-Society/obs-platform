-- V-2: venue directors (decision 0024 §2, decision 0030; docs/design/venue-director-events.md).
-- An administrator links a member's account to a venue, which makes the member that venue's
-- director: they send events at that venue, for an editor to review (V-4). Builds on M-2's
-- 20261126050904_profiles_and_roles.sql and A-2's 20261126071148_roles_management.sql.
--
-- A link is a member's profile and a published Sanity venue's _id. A venue can have several
-- directors, and a director several venues. Links live here, not in Sanity: any editor can change
-- content there, and who works where is personal data. A link isn't enough on its own: each time,
-- the website also checks that the member's membership is active at a director level and that the
-- venue is still published (lib/venues/directors.ts).
--
-- Who can do what:
--   - A member reads their own links, and nobody else's. They can't add or remove one, their own
--     included: only an administrator links someone to a venue.
--   - Administrators read, add and remove every link.
--   - Nobody changes a link in place (no UPDATE privilege): remove it and add another.
--   - Visitors (anon) can't read the table.
--   - created_by and created_at say who added a link and when. The database fills them in: a
--     signed-in member may insert profile_id and venue_id only.
--   - Deleting a member's account deletes their links. Deleting the account of the administrator
--     who added a link keeps the link, with created_by cleared.
--
-- The role check is M-2's private.has_role(), in the private schema, which the Data API doesn't
-- expose.

create table public.venue_directors (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- A published document's _id. Sanity's ids for drafts and release versions have a dot in them
  -- (drafts.<id>, versions.<release>.<id>); a published document's has none.
  venue_id text not null check (venue_id ~ '^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$'),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (profile_id, venue_id)
);

comment on table public.venue_directors is
  'Venue directors: members an administrator has linked to a venue. A member reads their own '
  'links; administrators read, add and remove every link.';
comment on column public.venue_directors.venue_id is
  'The venue''s _id in Sanity, as published: never a drafts. id.';
comment on column public.venue_directors.created_by is
  'The administrator who added the link. Null once their account is deleted.';

-- Deleting a profile sets created_by to null; the index saves scanning the table for it.
create index venue_directors_created_by_idx on public.venue_directors (created_by);

alter table public.venue_directors enable row level security;

-- As in M-2: start from nothing and grant only what the policies below use. INSERT covers the two
-- columns an administrator chooses, so created_by and created_at always come from the defaults.
revoke all on table public.venue_directors from anon, authenticated;
grant select, delete on table public.venue_directors to authenticated;
grant insert (profile_id, venue_id) on table public.venue_directors to authenticated;

create policy "Read own venue links; admins read all"
  on public.venue_directors
  for select
  to authenticated
  using (profile_id = (select auth.uid()) or (select private.has_role('admin')));

-- created_by can't be sent (no INSERT privilege on it), so it's the default, the administrator.
-- The check keeps it so even if a later grant allowed it.
create policy "Admins add venue links"
  on public.venue_directors
  for insert
  to authenticated
  with check ((select private.has_role('admin')) and created_by = (select auth.uid()));

create policy "Admins remove venue links"
  on public.venue_directors
  for delete
  to authenticated
  using ((select private.has_role('admin')));
