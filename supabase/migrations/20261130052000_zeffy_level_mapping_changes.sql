-- M-5: a record of every change to the Zeffy level mapping (zeffy_level_mappings). The mapping
-- decides which membership level each rate of the membership form buys, so the site keeps who
-- added, changed or removed a rate, when, and the level before and after (backlog M-5, decision
-- 0007; the payment review screen, app/admin/payments, is where administrators change it).
--
-- A trigger writes the record, whatever makes the change: an administrator on the screen, or
-- someone with database access (changed_by is then null). Nothing else writes it.
--
-- Who can do what:
--   - Administrators read the record through the Data API. Nobody else does: not members, other
--     staff or visitors.
--   - Nobody adds, changes or removes a row of it through the Data API, administrators included.

create table public.zeffy_level_mapping_changes (
  id bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  -- The administrator who made the change. Null when it came from outside the Data API (the local
  -- seed, SQL), or once their profile is deleted.
  changed_by uuid references public.profiles (id) on delete set null,
  change text not null check (change in ('added', 'changed', 'removed')),
  campaign_id text not null,
  rate_id text not null,
  -- The rate's level before the change (null when it was added) and after it (null when removed).
  old_level public.membership_level,
  new_level public.membership_level,
  constraint zeffy_level_mapping_changes_levels check (
    case change
      when 'added' then old_level is null and new_level is not null
      when 'changed' then old_level is not null and new_level is not null
      else old_level is not null and new_level is null
    end
  )
);

comment on table public.zeffy_level_mapping_changes is
  'Every change to zeffy_level_mappings: who made it, when, and the level before and after. '
  'Written by a trigger; administrators read it.';

create index zeffy_level_mapping_changes_rate_idx
  on public.zeffy_level_mapping_changes (campaign_id, rate_id, changed_at);
create index zeffy_level_mapping_changes_changed_by_idx
  on public.zeffy_level_mapping_changes (changed_by);

alter table public.zeffy_level_mapping_changes enable row level security;

-- Supabase's default privileges give anon, authenticated and service_role every privilege on new
-- tables in public. Start from nothing: administrators only read it, through the policy.
revoke all on table public.zeffy_level_mapping_changes from anon, authenticated, service_role;
grant select on table public.zeffy_level_mapping_changes to authenticated;

create policy "Admins read the Zeffy level mapping's changes"
  on public.zeffy_level_mapping_changes
  for select
  to authenticated
  using ((select private.has_role('admin')));

-- SECURITY DEFINER so that it can write the record, which nobody can write through the Data API.
-- auth.uid() is the administrator whose request made the change (null outside the Data API).
create function private.log_zeffy_level_mapping_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    insert into public.zeffy_level_mapping_changes
      (changed_by, change, campaign_id, rate_id, old_level, new_level)
    values (actor, 'added', new.campaign_id, new.rate_id, null, new.level);
    return new;
  end if;

  if tg_op = 'DELETE' then
    insert into public.zeffy_level_mapping_changes
      (changed_by, change, campaign_id, rate_id, old_level, new_level)
    values (actor, 'removed', old.campaign_id, old.rate_id, old.level, null);
    return old;
  end if;

  -- An UPDATE. The screen changes only the level; a change of ids is the old rate removed and the
  -- new one added.
  if (old.campaign_id, old.rate_id) is distinct from (new.campaign_id, new.rate_id) then
    insert into public.zeffy_level_mapping_changes
      (changed_by, change, campaign_id, rate_id, old_level, new_level)
    values
      (actor, 'removed', old.campaign_id, old.rate_id, old.level, null),
      (actor, 'added', new.campaign_id, new.rate_id, null, new.level);
  elsif old.level is distinct from new.level then
    insert into public.zeffy_level_mapping_changes
      (changed_by, change, campaign_id, rate_id, old_level, new_level)
    values (actor, 'changed', new.campaign_id, new.rate_id, old.level, new.level);
  end if;
  return new;
end;
$$;

revoke all on function private.log_zeffy_level_mapping_change() from public;

create trigger log_zeffy_level_mapping_change
  after insert or update or delete on public.zeffy_level_mappings
  for each row
  execute function private.log_zeffy_level_mapping_change();
