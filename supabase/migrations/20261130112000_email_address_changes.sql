-- op-0vy.31: a record of every change to a member's sign-in email address. It's written when the
-- address changes in Supabase Auth (auth.users.email), whatever made the change: the member's own
-- request on My Account, once both confirmation links are used, or someone with access to the
-- Supabase dashboard. By then Auth no longer has the old address, so this is where the site finds
-- it. The site moves the member's Zeffy contact from it to the new address
-- (lib/account/email-change.ts), since Zeffy files each contact under one address.
--
-- The trigger that already moves profiles.email when the address changes
-- (private.sync_profile_email, from 20261126050904_profiles_and_roles.sql) also writes the record,
-- in the same transaction as the change. Nothing else writes it.
--
-- Who can do what:
--   - Server code with the service role reads the record. Nobody else does: not members, staff or
--     visitors.
--   - Nobody adds, changes or removes a row through the Data API, the service role included. A
--     member's rows go when their account is deleted.

create table public.email_address_changes (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- The addresses before and after, as Supabase Auth had them.
  old_email text not null,
  new_email text not null,
  changed_at timestamptz not null default now()
);

comment on table public.email_address_changes is
  'Every change to a member''s sign-in email address: the address before and after, and when. '
  'Written by a trigger on auth.users; server code reads it with the service role.';

create index email_address_changes_profile_idx
  on public.email_address_changes (profile_id, changed_at);

alter table public.email_address_changes enable row level security;

-- Supabase's default privileges give anon, authenticated and service_role every privilege on new
-- tables in public. Start from nothing: server code only reads it. No policies, so row level
-- security shows the rows to nobody else.
revoke all on table public.email_address_changes from anon, authenticated, service_role;
grant select on table public.email_address_changes to service_role;

-- The same function as before, plus the record. CREATE OR REPLACE keeps its privileges (none for
-- anyone but its owner) and the trigger on auth.users that runs it when the address changes.
create or replace function private.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  -- Only for an account with a profile, and with an address on both sides, so the record can never
  -- stop Supabase Auth's change.
  if old.email is not null and new.email is not null then
    insert into public.email_address_changes (profile_id, old_email, new_email)
    select p.id, old.email, new.email
    from public.profiles as p
    where p.id = new.id;
  end if;
  return new;
end;
$$;
