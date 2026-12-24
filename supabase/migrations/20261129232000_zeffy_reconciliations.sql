-- M-5: the nightly Zeffy reconciliation's runs (backlog M-5, decision 0007;
-- docs/spec/architecture.md, "Zeffy → Supabase"). Builds on 20261129223846_zeffy_payments.sql.
--
-- Each night the daily job asks Zeffy for the payments created since its last run, with two days
-- of overlap, and puts each through the same rules as the webhook (lib/zeffy/reconcile.ts), so a
-- payment whose webhook never arrived is applied anyway. "Since its last run" needs a record of the
-- runs: zeffy_reconciliations keeps when each one started, from when it asked for payments, and
-- whether it got through all of them (finished_at). The next run starts from the last finished one,
-- so a run cut short by its time limit or an error leaves no gap. Rows older than 90 days are
-- deleted as runs go.
--
-- Nobody reads these through the Data API but the service role: the table has no policies, and
-- members and visitors have no privileges on it.

create table public.zeffy_reconciliations (
  id bigint generated always as identity primary key,
  -- The run's time (the daily job's), and the earliest creation time it asked Zeffy for.
  started_at timestamptz not null,
  created_from timestamptz not null,
  -- When it had gone through every payment Zeffy listed. Null when it stopped before.
  finished_at timestamptz,
  payments_seen integer not null default 0 check (payments_seen >= 0),
  constraint zeffy_reconciliations_window check (created_from <= started_at)
);

comment on table public.zeffy_reconciliations is
  'The nightly Zeffy reconciliation''s runs: when each started, the window it asked Zeffy for and '
  'whether it finished. Service role only.';

create index zeffy_reconciliations_finished_idx on public.zeffy_reconciliations (started_at)
  where finished_at is not null;

alter table public.zeffy_reconciliations enable row level security;

-- No policies, and no privileges for visitors or members. Supabase's default privileges give anon,
-- authenticated and service_role every privilege on new tables in public, TRUNCATE among them.
revoke all on table public.zeffy_reconciliations from anon, authenticated, service_role;
grant select, insert, update, delete on table public.zeffy_reconciliations to service_role;
