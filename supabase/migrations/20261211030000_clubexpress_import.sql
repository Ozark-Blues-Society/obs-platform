-- G-1: the ClubExpress import (backlog G-1; docs/clubexpress-import.md). Builds on M-2's profiles
-- (20261126050904_profiles_and_roles.sql) and M-5's payments (20261129223846_zeffy_payments.sql).
--
-- The importer (scripts/import/) reads the Society's member export from ClubExpress and, for each
-- member, finds their profile by email (members_with_email) or makes their account (Supabase Auth's
-- admin API, which makes the profile), then calls record_import_payment. That records the
-- membership ClubExpress had as one payment of kind 'import' and gives the profile its level and
-- expiry, in one transaction:
--   - expires_at is the day the ClubExpress membership ends (the importer passes the end of that
--     day, Central Time: ClubExpress counts the last day in), and status follows it by the daily
--     job's own rule (private.membership_status_at);
--   - joined_at is the day the member joined ClubExpress;
--   - auto_renew is false: on the website it means Zeffy renews the membership, and no imported
--     member has a Zeffy plan yet (their first Zeffy payment sets it, decision 0021);
--   - the names and phone fill in only what the profile lacks: what the member wrote themselves
--     stays;
--   - notes stay as they are: members can read their own profile's notes, so ClubExpress's staff
--     notes never go there.
-- The payment's period_end is that expiry, its amount 0 (nothing was paid to the website; the
-- membership was paid in ClubExpress) and its paid_at the day that membership year started, so a
-- Zeffy payment made since counts as the later one (apply_zeffy_payment's v_latest). No welcome
-- email is due: the member isn't new. in_zeffy keeps its default: only check and cash payments are
-- written to Zeffy (lib/zeffy/offline-payments.ts), and they're found by their kind.
--
-- Running the import again changes nothing: a member has one import payment at most (the unique
-- index below), and the function answers 'already_imported' for a member who has it. A member who
-- already has a membership on the website (joined or renewed on Zeffy, or a check or cash payment
-- recorded, before the import) isn't changed either: 'has_membership', for a person to compare the
-- two.
--
-- Who can do what: nothing changes for visitors, members or staff. A member reads their own import
-- payment as they read their other payments (payments' policies). The function is for the
-- importer, with the service role, only, and SECURITY INVOKER (supabase/tests/rls_baseline_test.sql
-- allows no SECURITY DEFINER function in public). supabase/tests/clubexpress_import_test.sql tests
-- it.

-- One import payment per member: the import's own record of who it has done.
create unique index payments_one_import_idx on public.payments (profile_id) where kind = 'import';

-- Records the ClubExpress membership of the member with p_profile_id (see the top of this file).
-- Returns the outcome and the member's expiry afterwards:
--   - 'imported', with the new payment's id;
--   - 'already_imported', with the import payment's id: nothing changes, whatever was passed;
--   - 'has_membership' when the profile has an expiry from something else: nothing changes.
-- Raises no_data_found (P0002) when the profile doesn't exist.
create function public.record_import_payment(
  p_profile_id uuid,
  p_level public.membership_level,
  p_expires_at timestamptz,
  p_paid_at timestamptz,
  p_joined_at timestamptz,
  p_first_name text,
  p_last_name text,
  p_phone text
)
returns table (outcome text, payment_id uuid, expires_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_payment_id uuid;
begin
  if p_level is null or p_expires_at is null or p_paid_at is null or p_joined_at is null then
    raise exception 'An imported membership needs a level, an expiry, a payment day and a join day'
      using errcode = 'invalid_parameter_value';
  end if;

  -- The member's row first, as apply_zeffy_payment and record_offline_payment take it: payments
  -- for the same member take turns.
  select * into v_profile from public.profiles as p where p.id = p_profile_id for update;
  if not found then
    raise exception 'No profile %', p_profile_id using errcode = 'no_data_found';
  end if;

  select pay.id into v_payment_id
  from public.payments as pay
  where pay.profile_id = p_profile_id and pay.kind = 'import';
  if found then
    return query select 'already_imported'::text, v_payment_id, v_profile.expires_at;
    return;
  end if;

  if v_profile.expires_at is not null then
    return query select 'has_membership'::text, null::uuid, v_profile.expires_at;
    return;
  end if;

  insert into public.payments as pay (
    profile_id, kind, amount_cents, paid_at, level, period_end, welcome_due
  )
  values (p_profile_id, 'import', 0, p_paid_at, p_level, p_expires_at, false)
  returning pay.id into v_payment_id;

  update public.profiles as p
  set
    level = p_level,
    expires_at = p_expires_at,
    status = private.membership_status_at(p_expires_at, now()),
    auto_renew = false,
    joined_at = p_joined_at,
    first_name = coalesce(p.first_name, nullif(left(btrim(p_first_name), 100), '')),
    last_name = coalesce(p.last_name, nullif(left(btrim(p_last_name), 100), '')),
    phone = coalesce(p.phone, nullif(btrim(p_phone), ''))
  where p.id = p_profile_id;

  return query select 'imported'::text, v_payment_id, p_expires_at;
end;
$$;

-- The importer only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.record_import_payment(
  uuid, public.membership_level, timestamptz, timestamptz, timestamptz, text, text, text
) from public, anon, authenticated;
grant execute on function public.record_import_payment(
  uuid, public.membership_level, timestamptz, timestamptz, timestamptz, text, text, text
) to service_role;
