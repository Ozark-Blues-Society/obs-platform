-- Auto-renew follows a renewal the member cancels in Zeffy (op-0vy.54, a follow-up to M-5;
-- decision 0007). profiles.auto_renew follows the member's latest Zeffy payment (a check or cash
-- payment has no subscription): apply_zeffy_payment sets it from each one it applies, and again
-- each time one it applied comes back. Two things kept it on after a member pressed Cancel Renewal
-- in Zeffy, which marks every payment of that subscription Stopped:
--   - when the payment's own status changes, payment.updated comes and the site reads the payment
--     again, but the rules (lib/zeffy/membership.ts) ignore a payment that isn't "succeeded"
--     before anything is written, so apply_zeffy_payment never sees it;
--   - Zeffy sends no event when only the subscription's status changes, and the nightly
--     reconciliation lists only the payments created in the last 30 days, so it never read a
--     year-old payment again.
-- While it stayed on, My Account said "Auto-renew: On" and never "Expiring soon", and the daily job
-- sent no renewal reminder, so the membership ended with no word from the site until the lapsed
-- email.
--
-- This migration adds:
--   - follow_zeffy_renewal, for a payment the site applied before and has just read again from
--     Zeffy, whatever its status: when it's the member's latest Zeffy payment, auto_renew follows
--     it. It changes nothing else, and nothing at all for a payment the site never applied;
--   - payments.renewal_checked_at and zeffy_renewals_to_check, for the nightly reconciliation
--     (lib/zeffy/reconcile.ts): it reads again the latest applied Zeffy payment of each member on
--     auto-renew whose membership ends in the next 35 days, the one read longest ago first, and
--     records when, so a member one run doesn't reach comes first in the next.
-- Both functions are for server code with the service role only, like apply_zeffy_payment.
-- supabase/tests/zeffy_renewals_test.sql tests them.

alter table public.payments add column renewal_checked_at timestamptz;

comment on column public.payments.renewal_checked_at is
  'When the nightly reconciliation last read this payment again from Zeffy, to see whether its '
  'member''s auto-renew still holds (zeffy_renewals_to_check). Null until then.';

-- For a Zeffy payment the site applied before, just read again from Zeffy (payment.updated, the
-- nightly reconciliation): records what Zeffy says about it now (zeffy_details) and, when it's the
-- member's latest Zeffy payment, sets auto_renew to p_auto_renew. The caller works that out from
-- the payment (lib/zeffy/membership.ts, autoRenews): on only while the payment still stands as
-- paid and its subscription is active. It's apply_zeffy_payment's rule for a payment applied
-- before, for a payment whatever its status: the period it gave stands, the level stays, flags are
-- flag_zeffy_payment's, and a check or cash payment (A-1) decides nothing.
--
-- It takes the payment's lock first, then the member's row, as apply_zeffy_payment does: runs on
-- the same payment take turns, and so do runs for the same member, so a newer payment applied for
-- the member meanwhile is seen, and decides instead.
--
-- Returns 'changed' (auto_renew changed), 'unchanged' (it was already that, a later Zeffy payment
-- decides, or it's a check or cash payment) or 'not_applied' (the site never applied the payment,
-- or the member's profile is gone: nothing was written), with the member's profile id.
create function public.follow_zeffy_renewal(
  p_zeffy_payment_id text,
  p_auto_renew boolean,
  p_zeffy_details jsonb
)
returns table (outcome text, profile_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
  v_profile public.profiles%rowtype;
  v_latest boolean;
begin
  -- The payment's lock before any row, as in apply_zeffy_payment and flag_zeffy_payment
  -- (20261130013856_zeffy_payment_lock.sql). While it's held, a payment applied before keeps its
  -- member: those two functions, the only ones that give a payment another member, take it too,
  -- and never move a payment applied before.
  perform pg_advisory_xact_lock(hashtextextended('public.payments ' || p_zeffy_payment_id, 0));

  select * into v_payment
  from public.payments as pay
  where pay.zeffy_payment_id = p_zeffy_payment_id;
  if not found or v_payment.period_end is null then
    return query select 'not_applied'::text, null::uuid;
    return;
  end if;

  -- The member's row next, as apply_zeffy_payment takes it: a payment being applied for the same
  -- member finishes first, or waits for this one. There's none when their profile was deleted
  -- since (profile_id is null then).
  select * into v_profile from public.profiles as p where p.id = v_payment.profile_id for update;
  if not found then
    return query select 'not_applied'::text, null::uuid;
    return;
  end if;

  -- apply_zeffy_payment's rule (v_latest_zeffy, 20261130073500_offline_payments.sql): auto_renew
  -- follows the member's latest Zeffy payment. A check or cash payment has no subscription: it
  -- decides nothing, even once it carries the id of the payment the website wrote to Zeffy for it
  -- (a refund of that one comes here), and it doesn't keep a Zeffy payment from deciding.
  v_latest := v_payment.kind = 'zeffy' and not exists (
    select 1
    from public.payments as later
    where later.profile_id = v_payment.profile_id
      and later.kind = 'zeffy'
      and later.period_end is not null
      and later.paid_at > v_payment.paid_at
      and later.zeffy_payment_id is distinct from p_zeffy_payment_id
  );

  update public.payments as pay set zeffy_details = p_zeffy_details where pay.id = v_payment.id;

  if v_latest and v_profile.auto_renew is distinct from p_auto_renew then
    update public.profiles as p set auto_renew = p_auto_renew where p.id = v_profile.id;
    return query select 'changed'::text, v_profile.id;
    return;
  end if;
  return query select 'unchanged'::text, v_profile.id;
end;
$$;

-- The latest applied Zeffy payment of each member on auto-renew whose membership ends after p_now
-- and by p_until: the one read again longest ago first (one never read again comes before any),
-- then the membership that ends soonest; at most p_limit. The nightly reconciliation reads each
-- again from Zeffy and records when in renewal_checked_at, so the members one run doesn't reach
-- come first in the next.
create function public.zeffy_renewals_to_check(
  p_now timestamptz,
  p_until timestamptz,
  p_limit integer
)
returns table (payment_id uuid, zeffy_payment_id text, profile_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select latest.id, latest.zeffy_payment_id, p.id
  from public.profiles as p
  cross join lateral (
    select pay.id, pay.zeffy_payment_id, pay.renewal_checked_at
    from public.payments as pay
    where pay.profile_id = p.id
      and pay.kind = 'zeffy'
      and pay.period_end is not null
    order by pay.paid_at desc, pay.created_at desc
    limit 1
  ) as latest
  where p.auto_renew
    and p.expires_at > p_now
    and p.expires_at <= p_until
  order by latest.renewal_checked_at nulls first, p.expires_at, p.id
  limit p_limit;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.follow_zeffy_renewal(text, boolean, jsonb)
  from public, anon, authenticated;
revoke all on function public.zeffy_renewals_to_check(timestamptz, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.follow_zeffy_renewal(text, boolean, jsonb) to service_role;
grant execute on function public.zeffy_renewals_to_check(timestamptz, timestamptz, integer)
  to service_role;
