-- Limits on the volunteer sign-up form (backlog P-5): a Form block on a page built in the Studio,
-- such as About & Volunteer, that emails each sign-up to the volunteer coordinator
-- (lib/volunteer/signup.ts).
--
-- Anyone can send the form, and each sign-up becomes an email from the Society's sending address.
-- A script could fill the coordinator's inbox and use up the site's daily sending quota, which the
-- members' emails share. So, as with the classifieds' messages (decision 0009) and the newsletter
-- box (security review finding F6, 20261130110000_newsletter_signups.sql), and with no third
-- party: so many sign-ups a day from one email address, from one network address, and on the
-- whole site.
--
-- volunteer_signups records each sign-up the site emails on: when, and hashes of the email and
-- network addresses, so the limits can count them. Neither address, and nothing else the person
-- typed: the email to the coordinator is the only copy. The limits look at the last day, and older
-- rows are deleted as new sign-ups come in, so the table holds about a day of sign-ups.
--
-- Nobody reads these through the Data API but the service role: the table has no policies, and
-- members and visitors have no privileges on it or on the function. The function lives in public
-- because server code calls it through the Data API; it is SECURITY INVOKER, so it runs with the
-- caller's rights (supabase/tests/rls_baseline_test.sql allows no SECURITY DEFINER function in
-- public).

create table public.volunteer_signups (
  id bigint generated always as identity primary key,
  -- SHA-256 (hex) of the email address, lowercased, and of the network address.
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  signed_up_at timestamptz not null default now()
);

comment on table public.volunteer_signups is
  'Volunteer sign-ups the site emailed to the coordinator: the time and hashes of the email and '
  'network addresses (not the addresses, nor anything else typed), for the daily limits. About a '
  'day of rows. Service role only.';

-- The limits count recent rows by address, by network and in all.
create index volunteer_signups_email_hash_idx
  on public.volunteer_signups (email_hash, signed_up_at);
create index volunteer_signups_ip_hash_idx on public.volunteer_signups (ip_hash, signed_up_at);
create index volunteer_signups_signed_up_at_idx on public.volunteer_signups (signed_up_at);

alter table public.volunteer_signups enable row level security;

-- No policies, and no privileges for visitors or members: only the service role, which bypasses
-- row level security, reads and writes these rows. Supabase's default privileges give anon and
-- authenticated everything on new tables in public, so take that back.
revoke all on table public.volunteer_signups from anon, authenticated;
grant select, insert, delete on table public.volunteer_signups to service_role;

-- Records a sign-up from the email and network addresses that hash to p_email_hash and p_ip_hash,
-- and returns the new row's id. In the last day, an email address may sign up p_email_limit
-- times, a network address p_ip_limit times, and the whole site p_daily_limit times. Past a limit,
-- nothing is recorded and it raises OB501 (the email address's), OB502 (the network address's) or
-- OB503 (the site's). A sign-up whose email then fails to go is deleted by its id, so it doesn't
-- count.
--
-- Sign-ups are recorded one at a time (a lock until the transaction ends), so sign-ups sent at the
-- same moment can't all pass the counts; a few a day won't queue for long. Rows older than a day
-- are deleted on the way.
create function public.record_volunteer_signup(
  p_email_hash text,
  p_ip_hash text,
  p_email_limit integer,
  p_ip_limit integer,
  p_daily_limit integer
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  recorded bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('volunteer_signups', 0));

  delete from public.volunteer_signups
  where volunteer_signups.signed_up_at <= now() - interval '1 day';

  if (
    select count(*)
    from public.volunteer_signups
    where volunteer_signups.email_hash = p_email_hash
      and volunteer_signups.signed_up_at > now() - interval '1 day'
  ) >= p_email_limit then
    raise exception 'this email address has had % sign-ups today', p_email_limit
      using errcode = 'OB501';
  end if;

  if (
    select count(*)
    from public.volunteer_signups
    where volunteer_signups.ip_hash = p_ip_hash
      and volunteer_signups.signed_up_at > now() - interval '1 day'
  ) >= p_ip_limit then
    raise exception 'this network address has had % sign-ups today', p_ip_limit
      using errcode = 'OB502';
  end if;

  if (
    select count(*)
    from public.volunteer_signups
    where volunteer_signups.signed_up_at > now() - interval '1 day'
  ) >= p_daily_limit then
    raise exception 'the site has had % sign-ups today', p_daily_limit using errcode = 'OB503';
  end if;

  insert into public.volunteer_signups (email_hash, ip_hash)
  values (p_email_hash, p_ip_hash)
  returning volunteer_signups.id into recorded;
  return recorded;
end;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.record_volunteer_signup(text, text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_volunteer_signup(text, text, integer, integer, integer)
  to service_role;
