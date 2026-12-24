-- Decision 0034's details of the five-year deletion (decision 0033), on top of
-- 20261221233000_delete_former_members.sql:
--
-- 1. Names on gigs. A gig a member sent from My Account (decision 0003, backlog N-1), or a venue's
--    director an event at their venue (decision 0030, backlog V-4), says in Sanity who sent it,
--    under "Submitted by": their name, their account's id and, for a director, the venue. When the
--    job deletes a former member's account, it takes "Submitted by" off the events they sent, and
--    the events stay in the calendar's history. The deletion is one transaction here, and Sanity
--    can't be part of it, so delete_former_member() now notes the account in gig_sender_removals,
--    in that transaction. The job's next step takes "Submitted by" off their events and then
--    deletes the note (lib/jobs/former-members.ts). One it can't finish keeps its note, so the next
--    run tries again, as listing_photo_deletions does for photos.
--
-- 2. Payments with no member. A membership payment with no member to count the 5 years from (one
--    closed by hand as unmatched on Payment review, or whose member's account was deleted by hand)
--    is deleted 5 years after it was paid, unless it's still waiting on the Payment review screen:
--    delete_payments_without_member(), which the job calls on every run. It counts on the Society's
--    calendar, as former_members_to_delete() does: one paid on May 31, 2022 stays through May 31,
--    2027 and goes on June 1. Payments with a member go with that member (decision 0033).

create table public.gig_sender_removals (
  -- The deleted account's id, as submittedBy.profileId has it on the events they sent. No foreign
  -- key: the account is gone.
  profile_id uuid primary key,
  account_deleted_at timestamptz not null default now()
);

comment on table public.gig_sender_removals is
  'Accounts deleted 5 years after their membership ended whose name the daily job still has to '
  'take off the gigs they sent, in Sanity (decision 0034). A row goes once no event names them. '
  'Server code with the service role only.';

alter table public.gig_sender_removals enable row level security;

-- No policies, and no privileges for visitors or members: only the service role, which bypasses
-- row level security, reads and writes these rows. Supabase's default privileges give anon and
-- authenticated everything on new tables in public, so take that back.
revoke all on table public.gig_sender_removals from anon, authenticated;
grant select, insert, delete on table public.gig_sender_removals to service_role;

-- As 20261221233000_delete_former_members.sql made it, and it notes the account for the step that
-- takes their name off the gigs they sent. Its privileges stay as they were.
create or replace function public.delete_former_member(p_profile_id uuid, p_now timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- A payment can be renewing them right now. Whatever records one locks the member's row first, or
  -- refers to it (a payment for the review list, a new role), so this waits for it to finish, and
  -- one that starts later waits for this and finds the member gone.
  perform from public.profiles where id = p_profile_id for update;

  -- Then ask again whether they're due. In a statement of its own: only a new one sees what was
  -- committed while the first waited.
  if not exists (
    select from public.former_members_to_delete(p_now) as due (id) where due.id = p_profile_id
  ) then
    return false;
  end if;

  delete from public.payments where profile_id = p_profile_id;

  -- Every photo in their folder, whether or not a listing still shows it.
  insert into public.listing_photo_deletions (photo_path)
  select photo.name
  from storage.objects as photo
  where photo.bucket_id = 'listing-photos'
    and photo.name like p_profile_id::text || '/%'
  on conflict (photo_path) do nothing;

  -- Their name on the gigs they sent, in Sanity, whether or not they sent any: only Sanity knows.
  insert into public.gig_sender_removals (profile_id)
  values (p_profile_id)
  on conflict (profile_id) do nothing;

  perform private.delete_account(p_profile_id);
  return true;
end;
$$;

-- Deletes the payments with no member that were paid more than 5 years before p_now (see the top of
-- this file), except those still waiting on the Payment review screen, and returns how many it
-- deleted. A p_now ahead of the database's own clock counts as now, so a wrong one deletes nothing
-- early.
create function public.delete_payments_without_member(p_now timestamptz)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with deleted as (
    delete from public.payments as p
    where p.profile_id is null
      and ((p.paid_at at time zone 'America/Chicago') + interval '5 years')::date
        < (least(p_now, now()) at time zone 'America/Chicago')::date
      and (p.review_reason is null or p.reviewed_at is not null)
    returning p.id
  )
  select count(*)::integer from deleted;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new functions
-- in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.delete_payments_without_member(timestamptz)
  from public, anon, authenticated;
grant execute on function public.delete_payments_without_member(timestamptz) to service_role;
