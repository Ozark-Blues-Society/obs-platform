-- V-4: a venue director's events have a daily limit of their own (decision 0030;
-- docs/design/venue-director-events.md). Builds on N-3's 20261130160000_gig_submissions.sql.
--
-- A venue's director sends events at that venue through the members' gig form, for an editor to
-- review. A venue can send a month of shows in one sitting, so it gets more events a day than a
-- member gets gigs, and the two are counted apart: neither uses up the other. The time between one
-- and the next holds for everything a member sends, gigs and events alike.
--
-- So gig_submissions also says which venue's director sent an event. The limits themselves are the
-- website's (lib/gigs/gig-state.ts). The table and the function stay for the service role only.

alter table public.gig_submissions
  -- A published document's _id in Sanity, as in public.venue_directors.
  add column venue_id text check (venue_id ~ '^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$');

comment on column public.gig_submissions.venue_id is
  'The venue whose director sent this event, as its _id in Sanity. Null: a member''s own gig.';

-- With a parameter more it's another function to Postgres, so the old one goes. The default keeps
-- the call without a venue working, which records a member's own gig as before.
drop function public.record_gig_submission(uuid, integer, integer);

-- Records a gig from the member p_profile_id and returns the new row's id. With p_venue_id, it's an
-- event they send as that venue's director. Whatever a member sends must be at least p_min_seconds
-- after the last thing they sent, and at most p_daily_limit of its kind in the last day: their own
-- gigs, or their events at that venue. Otherwise nothing is recorded and it raises OB401 (too soon
-- after the last one) or OB402 (the day's limit). A gig the website then fails to save in Sanity is
-- deleted by its id, so it doesn't count.
--
-- Gigs are recorded one at a time (a lock until the transaction ends), so two sent at the same
-- moment can't both pass: the second is too soon. That also keeps them from both passing the
-- website's count of gigs waiting, which it makes just before. Rows older than a day are deleted
-- on the way.
create function public.record_gig_submission(
  p_profile_id uuid,
  p_min_seconds integer,
  p_daily_limit integer,
  p_venue_id text default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  recorded bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('gig_submissions', 0));

  delete from public.gig_submissions
  where gig_submissions.submitted_at <= now() - interval '1 day';

  if exists (
    select 1
    from public.gig_submissions
    where gig_submissions.profile_id = p_profile_id
      and gig_submissions.submitted_at > now() - make_interval(secs => p_min_seconds)
  ) then
    raise exception 'this member sent a gig less than % seconds ago', p_min_seconds
      using errcode = 'OB401';
  end if;

  if (
    select count(*)
    from public.gig_submissions
    where gig_submissions.profile_id = p_profile_id
      and gig_submissions.venue_id is not distinct from p_venue_id
      and gig_submissions.submitted_at > now() - interval '1 day'
  ) >= p_daily_limit then
    raise exception 'this member has sent % gigs today', p_daily_limit using errcode = 'OB402';
  end if;

  insert into public.gig_submissions (profile_id, venue_id)
  values (p_profile_id, p_venue_id)
  returning gig_submissions.id into recorded;
  return recorded;
end;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.record_gig_submission(uuid, integer, integer, text)
  from public, anon, authenticated;
grant execute on function public.record_gig_submission(uuid, integer, integer, text)
  to service_role;
