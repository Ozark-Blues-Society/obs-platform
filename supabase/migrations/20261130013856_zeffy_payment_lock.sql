-- One run at a time for each Zeffy payment (op-0vy.43, a follow-up to M-5 part 1; decision 0007).
-- In 20261129223846_zeffy_payments.sql, apply_zeffy_payment locks the member's profile row first,
-- and flag_zeffy_payment the payment's row first. That left two races on one payment:
--   - The same payment applied for two different members at once (A-1: an administrator records a
--     check for one member, and Zeffy's webhook for it is matched by the buyer's email). Each run
--     locked only its own member, and neither saw the other's payment row yet, so the second
--     overwrote the first's: both members got the year, and the ledger named only the second.
--   - A payment applied and flagged at once (the webhook's stored copy says succeeded, the
--     reconciliation's fresh one says refunded) could deadlock: apply held the member's row and
--     waited for the payment's, while flag held the payment's row and, recording the member, waited
--     for the member's (the foreign key check locks it). Postgres then aborted one of the two.
-- Both functions now take the payment's advisory lock before any row, and hold it until the
-- transaction ends. Runs on the same payment take turns, and the later one sees what the earlier
-- one did: a payment applied meanwhile answers already_applied. Runs on different payments don't
-- wait for each other, and runs for the same member still take turns on the member's row.
-- supabase/tests/payments_test.sql checks that each function takes the lock;
-- supabase/tests/payments_race_test.sql runs both races.
--
-- The functions are 20261129223846_zeffy_payments.sql's, word for word, with the lock as their
-- first statement; what they do is described there. create or replace keeps their owner and
-- privileges (server code with the service role only).

-- apply_zeffy_payment, as in 20261129223846_zeffy_payments.sql, with the payment's lock first.
create or replace function public.apply_zeffy_payment(
  p_zeffy_payment_id text,
  p_profile_id uuid,
  p_expires_at_was timestamptz,
  p_period_end timestamptz,
  p_level public.membership_level,
  p_auto_renew boolean,
  p_amount_cents integer,
  p_currency text,
  p_paid_at timestamptz,
  p_first_name text,
  p_last_name text,
  p_zeffy_details jsonb,
  p_reviewed_by uuid default null
)
returns table (
  outcome text,
  payment_id uuid,
  expires_at timestamptz,
  first_membership boolean,
  welcome_due boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_payment public.payments%rowtype;
  v_recorded boolean;
  v_first boolean;
  v_latest boolean;
  v_payment_id uuid;
begin
  -- The payment's lock before any row: runs on the same payment take turns, whichever member
  -- each found (see 20261130013856_zeffy_payment_lock.sql).
  perform pg_advisory_xact_lock(hashtextextended('public.payments ' || p_zeffy_payment_id, 0));

  -- The member's row first: two runs applying payments for the same member (the webhook and the
  -- reconciliation, or Zeffy's payment.created and payment.completed) take turns here.
  select * into v_profile from public.profiles as p where p.id = p_profile_id for update;
  if not found then
    raise exception 'No profile %', p_profile_id using errcode = 'no_data_found';
  end if;

  select * into v_payment
  from public.payments as pay
  where pay.zeffy_payment_id = p_zeffy_payment_id
  for update;
  v_recorded := found;

  v_latest := not exists (
    select 1
    from public.payments as later
    where later.profile_id = p_profile_id
      and later.period_end is not null
      and later.paid_at > p_paid_at
      and later.zeffy_payment_id is distinct from p_zeffy_payment_id
  );

  if v_recorded and v_payment.period_end is not null then
    -- Applied before: the period stands. auto_renew still follows the latest payment, whose
    -- subscription Zeffy may have stopped since.
    update public.payments as pay
    set zeffy_details = p_zeffy_details
    where pay.id = v_payment.id;
    if v_latest and v_payment.profile_id = p_profile_id then
      update public.profiles as p set auto_renew = p_auto_renew where p.id = p_profile_id;
    end if;
    return query
      select
        'already_applied'::text, v_payment.id, v_profile.expires_at, false, v_payment.welcome_due;
    return;
  end if;

  if v_profile.expires_at is distinct from p_expires_at_was then
    return query select 'stale'::text, null::uuid, v_profile.expires_at, false, false;
    return;
  end if;

  v_first := v_profile.joined_at is null;

  insert into public.payments as pay (
    profile_id, kind, amount_cents, currency, paid_at, level, period_end, zeffy_payment_id,
    zeffy_details, welcome_due
  )
  values (
    p_profile_id, 'zeffy', p_amount_cents, p_currency, p_paid_at, p_level, p_period_end,
    p_zeffy_payment_id, p_zeffy_details, v_first
  )
  on conflict (zeffy_payment_id) do update
  set
    profile_id = excluded.profile_id,
    amount_cents = excluded.amount_cents,
    currency = excluded.currency,
    paid_at = excluded.paid_at,
    level = excluded.level,
    period_end = excluded.period_end,
    zeffy_details = excluded.zeffy_details,
    welcome_due = excluded.welcome_due,
    reviewed_at = case
      when pay.review_reason in ('unmapped_rate', 'unmatched') and pay.reviewed_at is null
        then now()
      else pay.reviewed_at
    end,
    reviewed_by = case
      when pay.review_reason in ('unmapped_rate', 'unmatched') and pay.reviewed_at is null
        then p_reviewed_by
      else pay.reviewed_by
    end,
    review_outcome = case
      when pay.review_reason in ('unmapped_rate', 'unmatched') and pay.reviewed_at is null
        then 'reprocessed'::public.payment_review_outcome
      else pay.review_outcome
    end
  returning pay.id into v_payment_id;

  update public.profiles as p
  set
    expires_at = p_period_end,
    status = private.membership_status_at(p_period_end, now()),
    level = case when v_latest then p_level else p.level end,
    auto_renew = case when v_latest then p_auto_renew else p.auto_renew end,
    joined_at = case
      when p.joined_at is null or p_paid_at < p.joined_at then p_paid_at
      else p.joined_at
    end,
    first_name = coalesce(p.first_name, nullif(left(btrim(p_first_name), 100), '')),
    last_name = coalesce(p.last_name, nullif(left(btrim(p_last_name), 100), ''))
  where p.id = p_profile_id;

  return query select 'applied'::text, v_payment_id, p_period_end, v_first, v_first;
end;
$$;

-- flag_zeffy_payment, as in 20261129223846_zeffy_payments.sql, with the payment's lock first.
create or replace function public.flag_zeffy_payment(
  p_zeffy_payment_id text,
  p_reason public.payment_review_reason,
  p_profile_id uuid,
  p_level public.membership_level,
  p_amount_cents integer,
  p_currency text,
  p_paid_at timestamptz,
  p_zeffy_details jsonb
)
returns table (outcome text, payment_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
begin
  -- The payment's lock before any row, as in apply_zeffy_payment: runs on the same payment take
  -- turns (see 20261130013856_zeffy_payment_lock.sql).
  perform pg_advisory_xact_lock(hashtextextended('public.payments ' || p_zeffy_payment_id, 0));

  insert into public.payments as pay (
    profile_id, kind, amount_cents, currency, paid_at, level, zeffy_payment_id, zeffy_details,
    review_reason, flagged_at
  )
  values (
    p_profile_id, 'zeffy', p_amount_cents, p_currency, p_paid_at, p_level, p_zeffy_payment_id,
    p_zeffy_details, p_reason, now()
  )
  on conflict (zeffy_payment_id) do nothing
  returning * into v_payment;
  if found then
    return query select 'flagged'::text, v_payment.id;
    return;
  end if;

  select * into v_payment
  from public.payments as pay
  where pay.zeffy_payment_id = p_zeffy_payment_id
  for update;

  -- Applied before, when its rate was mapped and its member found: a mapping removed since, or a
  -- profile's email changed since, doesn't put it back on the list.
  if v_payment.period_end is not null and p_reason in ('unmapped_rate', 'unmatched') then
    return query select 'already_applied'::text, v_payment.id;
    return;
  end if;

  update public.payments as pay
  set
    zeffy_details = p_zeffy_details,
    amount_cents = p_amount_cents,
    profile_id = case when pay.period_end is null then p_profile_id else pay.profile_id end,
    level = case when pay.period_end is null then p_level else pay.level end
  where pay.id = v_payment.id;

  if v_payment.review_reason is not distinct from p_reason then
    return query select 'already_flagged'::text, v_payment.id;
    return;
  end if;

  update public.payments as pay
  set
    review_reason = p_reason,
    flagged_at = now(),
    reviewed_at = null,
    reviewed_by = null,
    review_outcome = null
  where pay.id = v_payment.id;
  return query select 'flagged'::text, v_payment.id;
end;
$$;
