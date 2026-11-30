-- Check and cash payments recorded on the members screen (backlog A-1, decision 0007, "Check/cash
-- (A-1)"; docs/spec/architecture.md, "Zeffy → Supabase"). An administrator or membership manager
-- records a payment someone made by check or cash. The website records it and extends the
-- membership at once, by M-5's rules (lib/zeffy/membership.ts), then writes it to Zeffy
-- (POST /api/v1/payments), so Zeffy stays the Society's single ledger, and stores the id Zeffy gives
-- it. When Zeffy refuses or can't be reached, the payment stays, "not in Zeffy yet" (in_zeffy false,
-- with the reason in zeffy_error), and the daily job tries again (lib/zeffy/reconcile.ts).
--
-- What this adds:
--   - payments.zeffy_error, why a check or cash payment isn't in Zeffy yet, for the screen;
--     payments.request_id, the form that recorded the payment, so a form sent twice records one;
--     and payments.zeffy_write_claimed_at, so one try at a time writes a payment to Zeffy.
--   - record_offline_payment(): records the payment and changes the member's profile in one
--     transaction, with a compare-and-set on expires_at, as apply_zeffy_payment does.
--   - record_offline_payment_in_zeffy(): stores the id Zeffy gave the payment, after taking the
--     Zeffy payment's advisory lock, the one apply_zeffy_payment and flag_zeffy_payment take first
--     (20261130013856_zeffy_payment_lock.sql).
--   - apply_zeffy_payment, replaced with one more step: a payment recorded by hand in Zeffy, for a
--     member with a check or cash payment at the same level that isn't in Zeffy yet, is that
--     payment. It gets the Zeffy id, and the member's year isn't added again. And auto_renew
--     follows the member's latest Zeffy payment only: a check or cash payment has no subscription.
--
-- Why the last one: Zeffy sends payment.created (and payment.completed) for the payment the website
-- writes, and the webhook processes it at once (lib/zeffy/payments.ts). If that happens before the
-- website has stored the payment's id, or the website never got Zeffy's answer, the webhook finds no
-- payment with that id, and would apply it as a new one: a second year for one check. Both runs take
-- the Zeffy payment's lock first, so they take turns: whichever comes second finds the payment
-- linked ('already_applied' from apply_zeffy_payment, 'already_recorded' from
-- record_offline_payment_in_zeffy).
--
-- Who can do what: nothing changes for visitors, members or staff. The functions are for server code
-- with the service role only (the members screen's Server Function checks the role first), and
-- SECURITY INVOKER (supabase/tests/rls_baseline_test.sql allows no SECURITY DEFINER function in
-- public). supabase/tests/offline_payments_test.sql tests all of it.

alter table public.payments
  add column zeffy_error text check (char_length(zeffy_error) between 1 and 200),
  add column request_id uuid unique,
  add column zeffy_write_claimed_at timestamptz;

comment on column public.payments.zeffy_error is
  'Check and cash payments (A-1): why the last write to Zeffy didn''t go through, as a code (and '
  'Zeffy''s error code). Null once Zeffy has the payment.';
comment on column public.payments.request_id is
  'Check and cash payments (A-1): the members screen''s form that recorded the payment, so a form '
  'sent twice records it once.';
comment on column public.payments.zeffy_write_claimed_at is
  'Check and cash payments (A-1): when a try last took the payment''s write to Zeffy '
  '(lib/zeffy/offline-payments.ts). One try at a time: the website''s write and the daily job''s '
  'would otherwise both send it, and Zeffy would have it twice.';

-- Records a check or cash payment and extends the member's membership by it, in one transaction.
-- The caller has worked out the new expiry, p_period_end, from the member's expires_at, which it
-- read as p_expires_at_was (lib/zeffy/membership.ts). If expires_at has changed since (a payment
-- applied meanwhile), nothing changes and the outcome is 'stale': the caller reads the profile
-- again and starts over. A form already recorded (p_request_id) records nothing again:
-- 'already_recorded', with that payment's id.
--
-- The payment isn't in Zeffy yet (in_zeffy false) until record_offline_payment_in_zeffy stores
-- Zeffy's id. What it changes in the profile is what apply_zeffy_payment changes, except:
--   - auto_renew stays as it is: a Zeffy subscription carries on whatever else the member pays;
--   - the names stay as they are: the payment carries none;
--   - no welcome email is due: the member already has an account.
-- So expires_at becomes p_period_end, status follows it by the daily job's own rule, level follows
-- the latest payment, and joined_at becomes the earliest payment's date.
--
-- Returns the outcome ('recorded', 'already_recorded' or 'stale'), the payment's id and the
-- member's expires_at afterwards. Raises no_data_found (P0002) when the profile doesn't exist.
create function public.record_offline_payment(
  p_request_id uuid,
  p_profile_id uuid,
  p_kind public.payment_kind,
  p_level public.membership_level,
  p_amount_cents integer,
  p_paid_at timestamptz,
  p_expires_at_was timestamptz,
  p_period_end timestamptz,
  p_recorded_by uuid
)
returns table (outcome text, payment_id uuid, expires_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_payment_id uuid;
  v_latest boolean;
begin
  if p_kind is null or p_kind not in ('check', 'cash') then
    raise exception 'Not a check or cash payment: %', p_kind
      using errcode = 'invalid_parameter_value';
  end if;

  -- The member's row first, as apply_zeffy_payment takes it: payments for the same member take
  -- turns.
  select * into v_profile from public.profiles as p where p.id = p_profile_id for update;
  if not found then
    raise exception 'No profile %', p_profile_id using errcode = 'no_data_found';
  end if;

  select pay.id into v_payment_id from public.payments as pay where pay.request_id = p_request_id;
  if found then
    return query select 'already_recorded'::text, v_payment_id, v_profile.expires_at;
    return;
  end if;

  if v_profile.expires_at is distinct from p_expires_at_was then
    return query select 'stale'::text, null::uuid, v_profile.expires_at;
    return;
  end if;

  v_latest := not exists (
    select 1
    from public.payments as later
    where later.profile_id = p_profile_id
      and later.period_end is not null
      and later.paid_at > p_paid_at
  );

  insert into public.payments as pay (
    profile_id, kind, amount_cents, paid_at, level, period_end, in_zeffy, recorded_by, request_id
  )
  values (
    p_profile_id, p_kind, p_amount_cents, p_paid_at, p_level, p_period_end, false, p_recorded_by,
    p_request_id
  )
  returning pay.id into v_payment_id;

  update public.profiles as p
  set
    expires_at = p_period_end,
    status = private.membership_status_at(p_period_end, now()),
    level = case when v_latest then p_level else p.level end,
    joined_at = case
      when p.joined_at is null or p_paid_at < p.joined_at then p_paid_at
      else p.joined_at
    end
  where p.id = p_profile_id;

  return query select 'recorded'::text, v_payment_id, p_period_end;
end;
$$;

-- Stores the id Zeffy gave a check or cash payment the website wrote to it, with what Zeffy said
-- about it (the fields lib/zeffy/membership.ts reads), so the webhook and the nightly
-- reconciliation find the payment recorded and don't apply it again. It takes the Zeffy payment's
-- lock first, so a webhook run for the same payment and this take turns. Returns:
--   - 'recorded';
--   - 'already_recorded' when the payment has this id already (the webhook linked it first);
--   - 'conflict' when another payment has this Zeffy id, or this one has another: two records of
--     one payment, for a person to sort out. The payment counts as in Zeffy then, so the daily
--     job doesn't write it again.
-- Raises no_data_found (P0002) when there's no check or cash payment with p_payment_id.
create function public.record_offline_payment_in_zeffy(
  p_payment_id uuid,
  p_zeffy_payment_id text,
  p_zeffy_details jsonb
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('public.payments ' || p_zeffy_payment_id, 0));

  select * into v_payment from public.payments as pay where pay.id = p_payment_id for update;
  if not found or v_payment.kind not in ('check', 'cash') then
    raise exception 'No check or cash payment %', p_payment_id using errcode = 'no_data_found';
  end if;

  if v_payment.zeffy_payment_id = p_zeffy_payment_id then
    return 'already_recorded';
  end if;

  if v_payment.zeffy_payment_id is not null or exists (
    select 1 from public.payments as other where other.zeffy_payment_id = p_zeffy_payment_id
  ) then
    update public.payments as pay
    set in_zeffy = true, zeffy_error = 'conflict'
    where pay.id = p_payment_id;
    return 'conflict';
  end if;

  update public.payments as pay
  set
    zeffy_payment_id = p_zeffy_payment_id,
    in_zeffy = true,
    zeffy_error = null,
    zeffy_details = p_zeffy_details
  where pay.id = p_payment_id;
  return 'recorded';
end;
$$;

-- apply_zeffy_payment, as in 20261130013856_zeffy_payment_lock.sql (what it does is described in
-- 20261129223846_zeffy_payments.sql), with one more step after it looks the payment up: a payment
-- recorded by hand in Zeffy that is a check or cash payment from the members screen not in Zeffy
-- yet. And auto_renew follows the member's latest Zeffy payment, as before there were check and
-- cash payments: one of those neither sets it nor keeps a Zeffy payment from setting it. create or
-- replace keeps its owner and privileges (server code with the service role only).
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
  -- second time.
  if not v_recorded and p_zeffy_details ->> 'type' = 'manual' then
    select * into v_payment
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
    if found then
      update public.payments as pay
      set
        zeffy_payment_id = p_zeffy_payment_id,
        in_zeffy = true,
        zeffy_error = null,
        zeffy_details = p_zeffy_details
      where pay.id = v_payment.id;
      return query
        select
          'already_applied'::text, v_payment.id, v_profile.expires_at, false, v_payment.welcome_due;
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

-- Server code only. Supabase's default privileges let anon and authenticated execute new functions
-- in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.record_offline_payment(
  uuid, uuid, public.payment_kind, public.membership_level, integer, timestamptz, timestamptz,
  timestamptz, uuid
) from public, anon, authenticated;
revoke all on function public.record_offline_payment_in_zeffy(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_offline_payment(
  uuid, uuid, public.payment_kind, public.membership_level, integer, timestamptz, timestamptz,
  timestamptz, uuid
) to service_role;
grant execute on function public.record_offline_payment_in_zeffy(uuid, text, jsonb)
  to service_role;
