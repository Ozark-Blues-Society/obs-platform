-- No lapsed note while the member's payment waits on the payment review list (op-04s.33, a
-- follow-up to decision 0021; backlog E-2 and M-5). Replaces due_membership_emails() from
-- 20261130165800_renewal_reminders_setting.sql; the rest of what that file and
-- 20261126143035_membership_emails.sql say (the days, the catch-up, the claims) still holds.
--
-- The site can't apply every membership payment by itself. One whose rate isn't in the level
-- mapping (unmapped_rate), or that it can't match to one member (unmatched), goes to the review
-- list, and no membership changes until staff process it (20261129223846_zeffy_payments.sql).
-- Often it's a renewal: Zeffy keeps taking a member's yearly renewal under the address they typed
-- when they first paid, and once they have changed the address they sign in with, that payment
-- waits on the list, naming them (20261130184500_members_with_former_email.sql). The member has
-- paid, but their membership ends all the same, and 14 days later the lapsed note told them to
-- renew on the website, so to pay twice, or, on auto-renew, that Zeffy couldn't take the payment.
--
-- So the lapsed note isn't due, in either version, while such a payment of the member's waits: it
-- names them (profile_id), it changed no membership (no period_end) and its flag is open. Nothing
-- is claimed meanwhile, so when staff close the flag without applying the payment, the note goes
-- out on the next run, if that's still within its days (14 to 20 after the end). When they apply
-- it, the membership runs again, and no note is due. A payment refunded, lost in a dispute or
-- deleted in Zeffy before it was applied doesn't hold the note back: the member hasn't paid then.
--
-- Only a payment made in the six months before the membership ended, or since, counts. Memberships
-- last a year, so an older one belongs to an earlier renewal, and a flag nobody ever closed would
-- otherwise hold back the member's note every year.
--
-- The renewal reminders and notices before the end stay as they are. create or replace keeps the
-- function's owner and privileges (server code with the service role only).
-- supabase/tests/membership_emails_test.sql tests it.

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
          -- Not while a payment that may be this renewal waits on the review list: see the top of
          -- this file.
          and not exists (
            select 1
            from public.payments as waiting
            where waiting.profile_id = p.id
              and waiting.kind = 'zeffy'
              and waiting.period_end is null
              and waiting.review_reason in ('unmapped_rate', 'unmatched')
              and waiting.reviewed_at is null
              and waiting.paid_at >= p.expires_at - interval '6 months'
          )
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
