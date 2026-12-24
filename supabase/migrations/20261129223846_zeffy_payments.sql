-- M-5: Zeffy membership payments (backlog M-5, decision 0007; docs/spec/architecture.md, "People
-- and money" and "Zeffy → Supabase"). Builds on M-2's profiles
-- (20261126050904_profiles_and_roles.sql) and M-3's level mapping
-- (20261127231530_zeffy_level_mappings.sql).
--
-- Zeffy takes the membership payments; Supabase stays the source of truth for who is a member and
-- until when. Each Zeffy membership payment reaches the site twice: from Zeffy's webhook
-- (POST /api/zeffy/webhook) and from the nightly reconciliation in the daily job, which pulls the
-- recent payments so missed webhooks heal. Both go through the same code (lib/zeffy/), which:
--   1. decides from the payment alone whether it can change a membership (lib/zeffy/membership.ts):
--      a fully refunded payment, a lost dispute, a payment with no buyer email or with more than
--      one membership on it can't;
--   2. finds the level in zeffy_level_mappings, and the member by the buyer's email
--      (members_with_email, case-insensitive), creating the member when there's none;
--   3. works out the new expiry (the rules in lib/zeffy/membership.ts), then calls
--      apply_zeffy_payment, which records the payment and changes the member's profile in one
--      transaction, only if this payment hasn't been applied before; or flag_zeffy_payment, which
--      records a payment it can't apply and puts it on the admin review list.
--
-- payments is the ledger: one row per payment, whatever paid it (kind). Zeffy's id is unique, so a
-- payment recorded once is never applied twice, however often it arrives. Check and cash payments
-- (A-1) and the ClubExpress import (G-1) will add their own rows.
--
-- The admin review list is the payments whose review_reason is set and that nobody has reviewed:
--   - unmapped_rate: the rate isn't in zeffy_level_mappings, so the membership didn't change;
--   - unmatched: the payment couldn't be matched to one member (no buyer email, an email two
--     profiles share, or more than one membership in one payment), so nothing changed;
--   - refunded / dispute_lost: refunded in full, or a dispute lost. Access isn't removed
--     automatically: an administrator or membership manager decides;
--   - deleted: deleted in Zeffy (only hand-recorded or imported payments can be).
-- Reviewing one records who closed it, when, and how (resolved, dismissed, or reprocessed: applied
-- after an administrator added its rate to the mapping).
--
-- zeffy_events is the webhook's store: each verified event by Zeffy's event id, which stays the
-- same when Zeffy retries a delivery (for up to 3 days), so a retry is recognized and ignored. The
-- webhook answers as soon as the event is stored; events are processed from the store, each one
-- claimed first (claim_zeffy_events), so two runs never process the same event at once.
--
-- Who can do what:
--   - A member reads their own payments. Administrators and membership managers read every payment,
--     and close the open flags (reviewed_at, reviewed_by, review_outcome) as themselves; nothing
--     else in a payment can be changed through the Data API.
--   - zeffy_events and the functions are for server code with the service role only: no policies,
--     no privileges for visitors or members. The functions live in public because server code calls
--     them through the Data API; they are SECURITY INVOKER, so they run with the caller's rights
--     (supabase/tests/rls_baseline_test.sql allows no SECURITY DEFINER function in public).

create type public.payment_kind as enum ('zeffy', 'check', 'cash', 'import');

create type public.payment_review_reason as enum (
  'unmapped_rate',
  'unmatched',
  'refunded',
  'dispute_lost',
  'deleted'
);

create type public.payment_review_outcome as enum ('resolved', 'dismissed', 'reprocessed');

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  -- The member it paid for. Null while it's unmatched, or once that member's profile is deleted:
  -- the payment stays in the ledger.
  profile_id uuid references public.profiles (id) on delete set null,
  kind public.payment_kind not null,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'usd' check (currency ~ '^[a-z]{3}$'),
  paid_at timestamptz not null,
  -- The level it bought, from the mapping. Null when its rate isn't mapped.
  level public.membership_level,
  -- The expiry this payment gave the membership. Null until the payment is applied, so a payment
  -- with a period_end has changed a membership, once.
  period_end timestamptz,
  -- Zeffy's id for the payment. Check and cash payments (A-1) get the id Zeffy returns when they're
  -- written to Zeffy.
  zeffy_payment_id text unique check (char_length(zeffy_payment_id) between 1 and 64),
  -- Check and cash payments (A-1): false until Zeffy accepts them ("not in Zeffy yet").
  in_zeffy boolean not null default true,
  -- What Zeffy said about the payment when the site last read it: the fields that
  -- lib/zeffy/membership.ts reads (buyer, campaign and rate, refund and dispute, receipt link), for
  -- the review list and to process a flagged payment again.
  zeffy_details jsonb,
  review_reason public.payment_review_reason,
  flagged_at timestamptz,
  reviewed_at timestamptz,
  -- Null when the site closed the flag itself, or once the reviewer's profile is deleted.
  reviewed_by uuid references public.profiles (id) on delete set null,
  review_outcome public.payment_review_outcome,
  -- The welcome email (emails/welcome.tsx): due when this payment started someone's first
  -- membership, until it's sent.
  welcome_due boolean not null default false,
  welcome_sent_at timestamptz,
  -- Who recorded a check or cash payment (A-1).
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint payments_zeffy_id check (kind <> 'zeffy' or zeffy_payment_id is not null),
  constraint payments_applied_level check (period_end is null or level is not null),
  constraint payments_flagged_at check ((review_reason is null) = (flagged_at is null)),
  constraint payments_reviewed check ((reviewed_at is null) = (review_outcome is null)),
  constraint payments_reviewed_flag check (reviewed_at is null or review_reason is not null)
);

comment on table public.payments is
  'Membership payments: Zeffy''s, and later check, cash (A-1) and imported (G-1) ones. A member '
  'reads their own; administrators and membership managers read all and review the flagged ones.';

create index payments_profile_id_idx on public.payments (profile_id, paid_at);
create index payments_open_flags_idx on public.payments (flagged_at)
  where review_reason is not null and reviewed_at is null;
create index payments_reviewed_by_idx on public.payments (reviewed_by);
create index payments_recorded_by_idx on public.payments (recorded_by);

create table public.zeffy_events (
  -- Zeffy's event id: the same on every retry of a delivery.
  id text primary key check (char_length(id) between 1 and 64),
  -- payment.completed, payment.updated, ...
  type text not null check (char_length(type) between 1 and 64),
  -- The event as Zeffy sent it (its signature checked).
  payload jsonb not null,
  received_at timestamptz not null default now(),
  -- Null until the event has been processed.
  processed_at timestamptz,
  -- How many times a run has taken the event, and why the last one couldn't finish it.
  attempts integer not null default 0,
  last_error text check (char_length(last_error) <= 1000),
  -- A run that has taken the event holds it until then.
  lease_until timestamptz
);

comment on table public.zeffy_events is
  'Zeffy webhook events by Zeffy''s event id, processed from here. Service role only.';

create index zeffy_events_pending_idx on public.zeffy_events (received_at)
  where processed_at is null;

-- The member for a payment is found by the buyer's email, whatever its case.
create index profiles_email_lower_idx on public.profiles (lower(email));

alter table public.payments enable row level security;
alter table public.zeffy_events enable row level security;

-- Supabase's default privileges give anon, authenticated and service_role every privilege on new
-- tables in public, TRUNCATE (which skips row level security) among them. Start from nothing. A
-- table-level UPDATE grant would cover every column, so staff get UPDATE on the review columns
-- only.
revoke all on table public.payments, public.zeffy_events from anon, authenticated, service_role;
grant select on table public.payments to authenticated;
grant update (reviewed_at, reviewed_by, review_outcome) on table public.payments to authenticated;
grant select, insert, update, delete on table public.payments, public.zeffy_events
  to service_role;

create policy "Read own payments; admins and membership managers read all"
  on public.payments
  for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or (select private.has_role('admin'))
    or (select private.has_role('membership_manager'))
  );

-- Closing a flag: only an open one, only as yourself, and only as resolved or dismissed
-- (reprocessed is the site's, when it applies the payment).
create policy "Admins and membership managers review flagged payments"
  on public.payments
  for update
  to authenticated
  using (
    review_reason is not null
    and reviewed_at is null
    and ((select private.has_role('admin')) or (select private.has_role('membership_manager')))
  )
  with check (
    review_reason is not null
    and reviewed_at is not null
    and reviewed_by = (select auth.uid())
    and review_outcome in ('resolved', 'dismissed')
    and ((select private.has_role('admin')) or (select private.has_role('membership_manager')))
  );

-- The members whose profile has this email, whatever its case (Zeffy has the buyer's email as they
-- typed it). Usually one or none; two would be a member with two accounts, which a person sorts
-- out. expires_at goes back to apply_zeffy_payment as the caller got it, so it's compared exactly.
create function public.members_with_email(p_email text)
returns table (id uuid, expires_at timestamptz, joined_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.expires_at, p.joined_at
  from public.profiles as p
  where lower(p.email) = lower(btrim(p_email))
  order by p.id;
$$;

-- Applies a Zeffy membership payment to a member's profile and records it, in one transaction,
-- unless it was applied before. The caller has worked out the new expiry, p_period_end, from the
-- member's expires_at, which it read as p_expires_at_was (lib/zeffy/membership.ts). If expires_at
-- has changed since (another payment applied meanwhile), nothing changes and the outcome is
-- 'stale': the caller reads the profile again and starts over.
--
-- What it changes in the profile:
--   - expires_at becomes p_period_end, and status follows it by the daily job's own rule
--     (private.membership_status_at), so a refresh running at the same time keeps it;
--   - level and auto_renew follow the latest payment: a payment older than one already applied,
--     found late by the reconciliation, still adds its year but changes neither;
--   - joined_at becomes the earliest payment's date (set on the first payment);
--   - first_name and last_name are filled in from the buyer's when the profile has none.
-- A payment flagged unmapped_rate or unmatched that is applied now (processed again after an
-- administrator mapped its rate) has its flag closed as reprocessed, by p_reviewed_by.
--
-- Returns the outcome ('applied', 'already_applied' or 'stale'), the payment's id, the member's
-- expires_at afterwards, whether this payment started the member's first membership, and whether
-- its welcome email is still due. Raises no_data_found (P0002) when the profile doesn't exist.
create function public.apply_zeffy_payment(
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

-- Records a Zeffy membership payment that can't be applied as it stands, and flags it for the admin
-- review list with p_reason. It never changes a membership. A payment already flagged for the same
-- reason keeps its flag, open or reviewed, so a payment seen again (the reconciliation looks two
-- days back) doesn't come back to the list. A different reason opens a new flag in its place: a
-- payment refunded after it was applied, for instance.
--
-- For a payment not applied yet, it also records the member and level found so far (null when
-- unknown). An applied payment keeps its member, level and period.
--
-- Returns the outcome ('flagged'; 'already_flagged' when the flag was there; 'already_applied' for
-- an unmapped_rate or unmatched flag on a payment applied before, which changes nothing) and the
-- payment's id.
create function public.flag_zeffy_payment(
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

-- Takes up to p_limit webhook events that haven't been processed, oldest first, for
-- p_lease_seconds, and returns them. An event another run holds is skipped (its lease hasn't run
-- out), and so is one that p_max_attempts runs have already failed to process: those stay in the
-- table, with the last error, for a person to look at. The run that took an event records the
-- result itself: processed_at, or last_error and no lease, to try again later.
create function public.claim_zeffy_events(
  p_limit integer,
  p_lease_seconds integer,
  p_max_attempts integer
)
returns table (id text, type text, payload jsonb, attempts integer)
language sql
security invoker
set search_path = ''
as $$
  with picked as (
    select e.id
    from public.zeffy_events as e
    where e.processed_at is null
      and e.attempts < p_max_attempts
      and (e.lease_until is null or e.lease_until <= now())
    order by e.received_at, e.id
    limit p_limit
    for update skip locked
  )
  update public.zeffy_events as e
  set lease_until = now() + make_interval(secs => p_lease_seconds), attempts = e.attempts + 1
  from picked
  where e.id = picked.id
  returning e.id, e.type, e.payload, e.attempts;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new functions
-- in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.members_with_email(text) from public, anon, authenticated;
revoke all on function public.apply_zeffy_payment(
  text, uuid, timestamptz, timestamptz, public.membership_level, boolean, integer, text,
  timestamptz, text, text, jsonb, uuid
) from public, anon, authenticated;
revoke all on function public.flag_zeffy_payment(
  text, public.payment_review_reason, uuid, public.membership_level, integer, text, timestamptz,
  jsonb
) from public, anon, authenticated;
revoke all on function public.claim_zeffy_events(integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.members_with_email(text) to service_role;
grant execute on function public.apply_zeffy_payment(
  text, uuid, timestamptz, timestamptz, public.membership_level, boolean, integer, text,
  timestamptz, text, text, jsonb, uuid
) to service_role;
grant execute on function public.flag_zeffy_payment(
  text, public.payment_review_reason, uuid, public.membership_level, integer, text, timestamptz,
  jsonb
) to service_role;
grant execute on function public.claim_zeffy_events(integer, integer, integer) to service_role;
