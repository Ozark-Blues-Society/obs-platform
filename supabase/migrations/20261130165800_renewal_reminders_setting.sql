-- The renewal reminders under Zeffy (decision 0007, "Email"; backlog E-2, op-04s.17). Replaces
-- due_membership_emails() from 20261126143035_membership_emails.sql; the rest of what that file says
-- (the days, the catch-up, the claims, who can call it) still holds.
--
-- What changes:
--   - Members on yearly auto-renew get the reminders 30 and 7 days before their membership ends,
--     like everyone else (board decisions §4). That file left them out because Stripe, which took
--     the payments then, emailed them before it renewed; Zeffy has replaced Stripe. The daily job
--     sends them a notice instead of a reminder to pay: the membership renews by itself on that
--     date (emails/renewal-notice.tsx and emails/renewal-last-notice.tsx). So each email due now
--     says whether the member is on auto-renew (auto_renew), as the run finds them.
--   - p_renewal_reminders is false while Site settings' "Zeffy sends renewal reminders" is on (the
--     daily job reads it from Sanity: sanity/content/renewal-reminders.ts). Zeffy's reminders then
--     replace ours, so no reminder is due, for anyone; the lapsed note 14 days after a membership
--     ended still is. Null counts as false. Reminders that weren't due stay unclaimed: when the
--     setting goes off again, those still within their days (the first reminder until 8 days
--     before, the last until the membership ends) go out on the next run.
--   - The claims don't change. membership_emails still holds one email of each kind per membership
--     end, and a notice is claimed under its reminder's kind, so a member gets at most one 30-day
--     email and one 7-day email, notice or reminder, whatever happens to auto_renew in between.
--
-- The function's arguments and columns change, which CREATE OR REPLACE can't do, so it's dropped
-- and created again, and the service role is granted it again.

drop function public.due_membership_emails(timestamptz);

-- The membership emails due as of p_now that no run has claimed yet, with what the templates need.
-- Members without a level (never paid) get none.
create function public.due_membership_emails(p_now timestamptz, p_renewal_reminders boolean)
returns table (
  profile_id uuid,
  kind public.membership_email_kind,
  expires_at timestamptz,
  email text,
  first_name text,
  level public.membership_level,
  auto_renew boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, due.kind, p.expires_at, p.email, p.first_name, p.level, p.auto_renew
  from public.profiles as p
  -- Days from today to the day the membership ends, on the Society's calendar: 30 for the first
  -- reminder, negative once it has ended.
  cross join lateral (
    select
      (p.expires_at at time zone 'America/Chicago')::date
        - (p_now at time zone 'America/Chicago')::date as days_left
  ) as calendar
  cross join lateral (
    select
      case
        when p_renewal_reminders and p.expires_at > p_now and calendar.days_left between 8 and 30
          then 'renewal_reminder'
        when p_renewal_reminders and p.expires_at > p_now and calendar.days_left <= 7
          then 'renewal_last_reminder'
        when calendar.days_left between -20 and -14
          then 'membership_lapsed'
      end::public.membership_email_kind as kind
  ) as due
  where due.kind is not null
    and p.level is not null
    and not exists (
      select 1
      from public.membership_emails as claimed
      where claimed.profile_id = p.id
        and claimed.kind = due.kind
        and claimed.expires_at = p.expires_at
    )
  order by p.expires_at, p.id;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.due_membership_emails(timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.due_membership_emails(timestamptz, boolean) to service_role;
