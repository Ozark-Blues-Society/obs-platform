-- A former member's account and payment records are deleted 5 years after their membership ends
-- (decision 0033: the privacy policy promises it). Current members keep their whole history. Builds
-- on M-2's profiles (20261126050904_profiles_and_roles.sql), M-5's payments
-- (20261129223846_zeffy_payments.sql) and the notes of the photos to delete
-- (20261221213500_delete_expired_listings.sql).
--
-- The daily job (lib/jobs/former-members.ts), with the service role:
--   1. calls former_members_to_delete(now), which lists the members due;
--   2. calls delete_former_member(id, now) for each. Each is a transaction of its own: a member
--      whose deletion fails keeps everything, holds up no one else, and is due again the next day.
--
-- Who is due: a member whose membership ended more than 5 years ago (profiles.expires_at), on the
-- Society's calendar, in Central Time (America/Chicago). One that ended on May 31, 2022 stays
-- through May 31, 2027 and goes on June 1. One that ended on February 29 counts from February 28 in
-- a year without a 29th. The ClubExpress import counts the same way (recordLimit() in
-- scripts/import/plan.mts). Whoever rejoins has a later expires_at, so they aren't due.
--
-- Left alone, however long ago the membership ended:
--   - an account with no expires_at: it never had a membership, so there's nothing to count from;
--   - an account with a staff role, while it has one;
--   - a member with a payment waiting on the review list: it may turn out to renew them. The
--     renewal reminders wait for it too (20261204050700_reminders_wait_for_review.sql).
--
-- What goes:
--   - their payments. Deleting the account alone would only empty payments.profile_id and leave the
--     buyer's name and address in zeffy_details;
--   - their account in Supabase Auth, and with it (on delete cascade) their sign-ins, profile,
--     email records, address changes, gig submissions, venue links and listings;
--   - what Auth logged about the account (auth.audit_log_entries), which holds their address.
-- Their listings' photos are noted in listing_photo_deletions, and the job's classifieds step
-- deletes them: SQL can't. mailerlite_subscribers keeps its row on purpose. The next sync takes the
-- person out of the member groups and then deletes it (20261126193121_mailerlite_subscribers.sql).

-- The profile ids of the members due as of p_now (see the top of this file), the longest ended
-- first. A p_now ahead of the database's own clock counts as now, so a wrong one deletes nobody
-- early.
create function public.former_members_to_delete(p_now timestamptz)
returns setof uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id
  from public.profiles as p
  where ((p.expires_at at time zone 'America/Chicago') + interval '5 years')::date
      < (least(p_now, now()) at time zone 'America/Chicago')::date
    and not exists (select from public.user_roles as r where r.profile_id = p.id)
    and not exists (
      select
      from public.payments as waiting
      where waiting.profile_id = p.id
        and waiting.review_reason is not null
        and waiting.reviewed_at is null
    )
  order by p.expires_at, p.id;
$$;

-- Deletes an account in Supabase Auth, everything that goes with it, and what Auth logged about it:
-- what the person did (actor_id), and what someone else did to their account (traits.user_id). The
-- service role has no privileges on Auth's tables, so this runs with its owner's. It's in private,
-- which the Data API doesn't expose, and only delete_former_member() calls it.
create function private.delete_account(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.audit_log_entries
  where payload ->> 'actor_id' = p_user_id::text
    or payload -> 'traits' ->> 'user_id' = p_user_id::text;

  delete from auth.users where id = p_user_id;
$$;

-- Deletes one former member's payments and account, all or nothing. Returns false, and changes
-- nothing, when they aren't due any more, or are gone.
create function public.delete_former_member(p_profile_id uuid, p_now timestamptz)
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

  perform private.delete_account(p_profile_id);
  return true;
end;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new functions
-- in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function
  public.former_members_to_delete(timestamptz),
  public.delete_former_member(uuid, timestamptz),
  private.delete_account(uuid)
  from public, anon, authenticated;
grant execute on function
  public.former_members_to_delete(timestamptz),
  public.delete_former_member(uuid, timestamptz),
  private.delete_account(uuid)
  to service_role;
