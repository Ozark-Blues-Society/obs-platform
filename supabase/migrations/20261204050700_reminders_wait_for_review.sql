-- No reminder to renew while the member's payment waits on the payment review list (op-04s.35, a
-- follow-up to op-04s.33 and op-0vy.75; backlog E-2 and M-5). Replaces due_membership_emails() from
-- 20261204023700_lapsed_note_waits_for_review.sql. What that file says about the payments that wait
-- still holds: which ones count, and why only those made in the six months before the membership
-- ends, or after that. So does the rest of 20261130165800_renewal_reminders_setting.sql and
-- 20261126143035_membership_emails.sql: the days, the catch-up, the setting, the claims.
--
-- Until now only the lapsed note waited for such a payment. A member who isn't on auto-renew can
-- pay before their membership ends, and the payment can go to the list: its rate isn't in the level
-- mapping, or they paid with an address they no longer sign in with. Their end date doesn't move
-- until staff apply it, so the reminders 30 and 7 days before that date still told them to renew,
-- and so to pay twice.
--
-- Now every email that asks the member to pay waits while such a payment of theirs does: both
-- reminders to renew, as well as both versions of the lapsed note. The notices that a member on
-- yearly auto-renew gets in place of the reminders go out as before: they say that the membership
-- renews by itself, and ask for nothing. Nothing is claimed meanwhile, so when staff close the flag
-- without applying the payment, the reminder goes out on the next run, if that's still within its
-- days (the first from 30 to 8 days before the end, the last from 7 days before until then). When
-- they apply it, the new end date decides.
--
-- My Account and the Join page go by the same condition (waitingPaymentCounts() in
-- lib/members/membership.ts), so they and the emails agree.
--
-- create or replace keeps the function's owner and privileges (server code with the service role
-- only). supabase/tests/membership_emails_test.sql tests it.

-- The membership emails due as of p_now that no run has claimed yet, with what the templates need.
-- Members without a level (never paid) get none.
create or replace function public.due_membership_emails(
  p_now timestamptz,
  p_renewal_reminders boolean
)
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
    -- Nothing that asks for a payment while one that may be this renewal waits on the review list:
    -- see the top of this file. On auto-renew, only the lapsed note asks for one.
    and (
      (p.auto_renew and due.kind <> 'membership_lapsed')
      or not exists (
        select 1
        from public.payments as waiting
        where waiting.profile_id = p.id
          and waiting.kind = 'zeffy'
          and waiting.period_end is null
          and waiting.review_reason in ('unmapped_rate', 'unmatched')
          and waiting.reviewed_at is null
          and waiting.paid_at >= p.expires_at - interval '6 months'
      )
    )
  order by p.expires_at, p.id;
$$;
