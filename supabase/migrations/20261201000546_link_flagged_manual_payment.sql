-- A payment recorded by hand in Zeffy that went to the review list first is still the member's
-- waiting check or cash payment (op-19k.9, a follow-up to A-1; decision 0007).
--
-- apply_zeffy_payment links a payment recorded by hand in Zeffy (type manual) to the member's check
-- or cash payment at the same level that isn't in Zeffy yet, instead of adding a second year
-- (20261130073500_offline_payments.sql). It did that only for a payment the site hadn't recorded.
-- But a volunteer who records a check in Zeffy by hand, after Zeffy refused the website's write,
-- can use a rate the level mapping doesn't have (another form), or Zeffy can have the member's
-- former sign-in address. The payment is then flagged ('unmapped_rate' or 'unmatched'):
-- flag_zeffy_payment records it, with Zeffy's id and no period_end, on the review list. Processed
-- again later (Process again, Add the rate and apply the payment, Apply to this member, the
-- reconciliation, payment.updated), it was recorded, so the link step was skipped, and it was
-- applied as a new payment: a second year for one check. The check stayed not in Zeffy, so the
-- nightly retry wrote it to Zeffy again (lib/zeffy/offline-payments.ts doesn't look for a payment
-- the site has recorded), and Zeffy had it twice: two confirmation emails, one check.
--
-- Now the link step also takes a payment the site recorded that changed no membership (a 'zeffy'
-- row with no period_end), whatever its flag:
--   - its row goes: one payment has one row, Zeffy's id is unique, and a 'zeffy' row needs it;
--   - the check gets the id and Zeffy's details and is in Zeffy, as an unflagged payment's would;
--   - the check takes over the flag. An open flag that kept the payment from being applied
--     ('unmapped_rate', 'unmatched') closes as reprocessed, by whoever processed it again (null:
--     the site), as applying it closes it; any other flag stays as it was (an open refund stays on
--     the list for a person), and a closed one keeps its review;
--   - the outcome is 'linked', so the review list can say what happened.
-- A payment the site recorded and applied (it has a period_end) is never linked, and one it hadn't
-- recorded still answers 'already_applied'. supabase/tests/offline_payments_test.sql tests both
-- flag reasons, in both orders, and the rest.
--
-- The function is 20261130073500_offline_payments.sql's, with that step changed. create or replace
-- keeps its owner and privileges (server code with the service role only).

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
  v_waiting public.payments%rowtype;
  v_recorded boolean;
  v_closes boolean;
  v_first boolean;
  v_latest boolean;
  v_latest_zeffy boolean;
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

  -- A check or cash payment recorded on the members screen (A-1, record_offline_payment) whose
  -- Zeffy id isn't stored yet: Zeffy can send payment.created for the payment the website just
  -- wrote before the website has stored its id, the website may never have had Zeffy's answer, or
  -- a person recorded the payment by hand in Zeffy after Zeffy refused the website's write. Either
  -- way it's that payment: recorded by hand in Zeffy (type manual, as the website's writes are),
  -- for the same member, at the same level. It gets the Zeffy id, and its year isn't added a
  -- second time. So does a payment the site recorded without applying it: one on the review list
  -- (flag_zeffy_payment), processed again now.
  if p_zeffy_details ->> 'type' = 'manual'
    and (not v_recorded or (v_payment.kind = 'zeffy' and v_payment.period_end is null))
  then
    select * into v_waiting
    from public.payments as pay
    where pay.profile_id = p_profile_id
      and pay.kind in ('check', 'cash')
      and not pay.in_zeffy
      and pay.zeffy_payment_id is null
      and pay.level = p_level
      and pay.period_end is not null
    order by pay.paid_at, pay.id
    limit 1
    for update;
    if found and v_recorded then
      -- One payment, one row, and Zeffy's id is unique: the flag's row goes, and the check takes
      -- over its flag. An open one that kept the payment from being applied closes as
      -- reprocessed, as applying it would close it (below); any other stays as it was.
      v_closes := v_payment.review_reason in ('unmapped_rate', 'unmatched')
        and v_payment.reviewed_at is null;
      delete from public.payments as pay where pay.id = v_payment.id;
      update public.payments as pay
      set
        zeffy_payment_id = p_zeffy_payment_id,
        in_zeffy = true,
        zeffy_error = null,
        zeffy_details = p_zeffy_details,
        review_reason = v_payment.review_reason,
        flagged_at = v_payment.flagged_at,
        reviewed_at = case when v_closes then now() else v_payment.reviewed_at end,
        reviewed_by = case when v_closes then p_reviewed_by else v_payment.reviewed_by end,
        review_outcome = case
          when v_closes then 'reprocessed'::public.payment_review_outcome
          else v_payment.review_outcome
        end
      where pay.id = v_waiting.id;
      return query
        select 'linked'::text, v_waiting.id, v_profile.expires_at, false, v_waiting.welcome_due;
      return;
    elsif found then
      update public.payments as pay
      set
        zeffy_payment_id = p_zeffy_payment_id,
        in_zeffy = true,
        zeffy_error = null,
        zeffy_details = p_zeffy_details
      where pay.id = v_waiting.id;
      return query
        select
          'already_applied'::text, v_waiting.id, v_profile.expires_at, false,
          v_waiting.welcome_due;
      return;
    end if;
  end if;

  v_latest := not exists (
    select 1
    from public.payments as later
    where later.profile_id = p_profile_id
      and later.period_end is not null
      and later.paid_at > p_paid_at
      and later.zeffy_payment_id is distinct from p_zeffy_payment_id
  );
  -- auto_renew follows the member's latest Zeffy payment. A check or cash payment (A-1) has no
  -- subscription: it doesn't set auto_renew, even once it carries the id of the payment the
  -- website wrote to Zeffy for it, and it doesn't keep a Zeffy payment from setting it.
  v_latest_zeffy := not exists (
    select 1
    from public.payments as later
    where later.profile_id = p_profile_id
      and later.kind = 'zeffy'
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
    if v_latest_zeffy and v_payment.kind = 'zeffy' and v_payment.profile_id = p_profile_id then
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
    auto_renew = case when v_latest_zeffy then p_auto_renew else p.auto_renew end,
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
