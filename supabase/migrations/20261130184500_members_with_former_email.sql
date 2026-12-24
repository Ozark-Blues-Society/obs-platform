-- op-0vy.58: Zeffy membership payments under a member's former sign-in address.
--
-- Since op-0vy.31 a member can change the address they sign in with. The webhook and the nightly
-- reconciliation find a payment's member by the buyer's address (members_with_email), and make an
-- account for an address no profile has. Zeffy's yearly renewals (auto-renew) may keep the buyer
-- address typed at the first checkout, so the member's next renewal after a change would make a
-- second account for the old address and give it the year, while their own account lapsed. A
-- payment applied before and read again from Zeffy after the change (payment.updated, or the
-- reconciliation over the next nights) would make that account too, though it changes nothing else.
--
-- members_with_former_email finds the members who signed in with an address before and don't now,
-- from the record of address changes (email_address_changes, 20261130112000_email_address_changes.sql).
-- lib/zeffy/payments.ts asks it before making an account: a payment under such an address goes to
-- the review list as unmatched, naming the member when there's one, and no account is made. The
-- address may be someone else's by then (a family's, say), so an administrator or membership
-- manager checks whose payment it is, then applies it to that member from the list
-- (docs/volunteer-guide/payment-review.md).
--
-- Who can do what: server code with the service role only, as for members_with_email. The function
-- is SECURITY INVOKER: the service role reads email_address_changes and profiles itself.

-- The look-up goes by the address whatever its case, as members_with_email's does in profiles.
create index email_address_changes_old_email_idx
  on public.email_address_changes (lower(old_email));

-- The members who signed in with p_email before (whatever its case, and around spaces) and don't
-- now: each one's profile id, expires_at, and the address they sign in with now. A member who has
-- changed back to it signs in with it again, so members_with_email finds them instead.
create function public.members_with_former_email(p_email text)
returns table (id uuid, expires_at timestamptz, email text)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.expires_at, p.email
  from public.profiles as p
  where exists (
      select 1
      from public.email_address_changes as c
      where c.profile_id = p.id and lower(c.old_email) = lower(btrim(p_email))
    )
    and lower(p.email) <> lower(btrim(p_email))
  order by p.id;
$$;

-- Server code only. Supabase's default privileges let anon and authenticated execute new functions
-- in public, and revoking from public leaves those grants, so revoke them by name.
revoke all on function public.members_with_former_email(text) from public, anon, authenticated;
grant execute on function public.members_with_former_email(text) to service_role;
