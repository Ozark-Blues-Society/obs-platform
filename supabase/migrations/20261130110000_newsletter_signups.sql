-- Limits on the blog's newsletter signup box (decision 0015; security review finding F6,
-- docs/security-review.md; bead op-3ad.2).
--
-- Anyone can type an address into the box, and each new address makes MailerLite email a link to
-- confirm it from the Society's account (double opt-in). A script could make the Society email
-- people who never asked, which can hurt the account's standing, and use up MailerLite's 120
-- requests a minute, which the member sync shares. So, as with the classifieds' messages (decision
-- 0009, 20261127195203_listing_messages.sql) and with no third party: so many signups a day from
-- one email address, from one network address, and on the whole site
-- (lib/newsletter/signup.ts).
--
-- newsletter_signups records each signup the site passes on to MailerLite: when, and hashes of
-- the email and network addresses, so the limits can count them. Neither address itself. The
-- limits look at the last day, and older rows are deleted as new signups come in, so the table
-- holds about a day of signups. MailerLite keeps the subscribers; this is only for counting.
--
-- Nobody reads these through the Data API but the service role: the table has no policies, and
-- members and visitors have no privileges on it or on the function. The function lives in public
-- because server code calls it through the Data API; it is SECURITY INVOKER, so it runs with the
-- caller's rights (supabase/tests/rls_baseline_test.sql allows no SECURITY DEFINER function in
-- public).

create table public.newsletter_signups (
  id bigint generated always as identity primary key,
  -- SHA-256 (hex) of the email address, lowercased, and of the network address.
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  signed_up_at timestamptz not null default now()
);

comment on table public.newsletter_signups is
  'Newsletter signups the blog''s box passed on to MailerLite: the time and hashes of the email '
  'and network addresses (not the addresses), for the daily limits. About a day of rows. Service '
  'role only.';

-- The limits count recent rows by address, by network and in all.
create index newsletter_signups_email_hash_idx
  on public.newsletter_signups (email_hash, signed_up_at);
create index newsletter_signups_ip_hash_idx on public.newsletter_signups (ip_hash, signed_up_at);
create index newsletter_signups_signed_up_at_idx on public.newsletter_signups (signed_up_at);

alter table public.newsletter_signups enable row level security;

-- No policies, and no privileges for visitors or members: only the service role, which bypasses
-- row level security, reads and writes these rows. Supabase's default privileges give anon and
-- authenticated everything on new tables in public, so take that back.
revoke all on table public.newsletter_signups from anon, authenticated;
grant select, insert, delete on table public.newsletter_signups to service_role;

-- Records a signup from the email and network addresses that hash to p_email_hash and p_ip_hash,
-- and returns the new row's id. In the last day, an email address may sign up p_email_limit
-- times, a network address p_ip_limit times, and the whole site p_daily_limit times. Past a limit,
-- nothing is recorded and it raises OB301 (the email address's), OB302 (the network address's) or
-- OB303 (the site's). A signup MailerLite then fails to take is deleted by its id, so it doesn't
-- count.
--
-- Signups are recorded one at a time (a lock until the transaction ends), so signups sent at the
-- same moment can't all pass the counts; a few a day won't queue for long. Rows older than a day
-- are deleted on the way.
create function public.record_newsletter_signup(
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
  perform pg_advisory_xact_lock(hashtextextended('newsletter_signups', 0));

  delete from public.newsletter_signups
  where newsletter_signups.signed_up_at <= now() - interval '1 day';

  if (
    select count(*)
    from public.newsletter_signups
    where newsletter_signups.email_hash = p_email_hash
      and newsletter_signups.signed_up_at > now() - interval '1 day'
  ) >= p_email_limit then
    raise exception 'this email address has had % signups today', p_email_limit
      using errcode = 'OB301';
  end if;

  if (
    select count(*)
    from public.newsletter_signups
    where newsletter_signups.ip_hash = p_ip_hash
      and newsletter_signups.signed_up_at > now() - interval '1 day'
  ) >= p_ip_limit then
    raise exception 'this network address has had % signups today', p_ip_limit
      using errcode = 'OB302';
  end if;

  if (
    select count(*)
    from public.newsletter_signups
    where newsletter_signups.signed_up_at > now() - interval '1 day'
  ) >= p_daily_limit then
    raise exception 'the site has had % signups today', p_daily_limit using errcode = 'OB303';
  end if;

  insert into public.newsletter_signups (email_hash, ip_hash)
  values (p_email_hash, p_ip_hash)
  returning newsletter_signups.id into recorded;
  return recorded;
end;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new
-- functions in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.record_newsletter_signup(text, text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_newsletter_signup(text, text, integer, integer, integer)
  to service_role;
