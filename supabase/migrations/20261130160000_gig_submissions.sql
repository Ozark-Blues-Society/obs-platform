-- The pace of member gig submissions (decision 0003, backlog N-3).
--
-- Band, Business and Sponsor members send gigs from My Account, and each one becomes a Sanity
-- draft that the editors review (lib/gigs/gig-actions.ts). Decision 0003 limits them: five gigs
-- waiting for an editor at most, which the website counts in Sanity, where the editors' decisions
-- are; and a basic rate limit, which is this. A member's gigs are spaced a little apart and so many
-- a day, so neither a script nor a double click can pile drafts up for the editors.
--
-- gig_submissions records each gig the website saves: who sent it and when. Nothing else: the gig
-- itself is in Sanity. The limits look at the last day, and older rows are deleted as new gigs come
-- in, so the table holds about a day of rows.
--
-- Nobody reads these through the Data API but the service role: the table has no policies, and
-- members and visitors have no privileges on it or on the function. The function lives in public
-- because server code calls it through the Data API; it is SECURITY INVOKER, so it runs with the
-- caller's rights (supabase/tests/rls_baseline_test.sql allows no SECURITY DEFINER function in
-- public).

create table public.gig_submissions (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  submitted_at timestamptz not null default now()
);

comment on table public.gig_submissions is
  'Gigs members sent from My Account (decision 0003): who and when, for the rate limit. The gigs '
  'are Sanity drafts. About a day of rows. Service role only.';

-- The limits count a member's recent rows.
create index gig_submissions_profile_id_idx on public.gig_submissions (profile_id, submitted_at);

alter table public.gig_submissions enable row level security;

-- No policies, and no privileges for visitors or members: only the service role, which bypasses
-- row level security, reads and writes these rows. Supabase's default privileges give anon and
-- authenticated everything on new tables in public, so take that back.
revoke all on table public.gig_submissions from anon, authenticated;
grant select, insert, delete on table public.gig_submissions to service_role;

-- Records a gig from the member p_profile_id and returns the new row's id. A member's gigs must be
-- at least p_min_seconds apart, and at most p_daily_limit in the last day. Otherwise nothing is
-- recorded and it raises OB401 (too soon after the last one) or OB402 (the day's limit). A gig the
-- website then fails to save in Sanity is deleted by its id, so it doesn't count.
--
-- Gigs are recorded one at a time (a lock until the transaction ends), so two sent at the same
-- moment can't both pass: the second is too soon. That also keeps them from both passing the
-- website's count of gigs waiting, which it makes just before. Rows older than a day are deleted
-- on the way.
create function public.record_gig_submission(
  p_profile_id uuid,
  p_min_seconds integer,
  p_daily_limit integer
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
      and gig_submissions.submitted_at > now() - interval '1 day'
  ) >= p_daily_limit then
    raise exception 'this member has sent % gigs today', p_daily_limit using errcode = 'OB402';
  end if;

  insert into public.gig_submissions (profile_id)
  values (p_profile_id)
  returning gig_submissions.id into recorded;
  return recorded;
end;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.record_gig_submission(uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_gig_submission(uuid, integer, integer) to service_role;
