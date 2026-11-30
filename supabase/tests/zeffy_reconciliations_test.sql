-- The nightly Zeffy reconciliation's runs (backlog M-5):
-- supabase/migrations/20261129232000_zeffy_reconciliations.sql. Only the service role reaches
-- them.
begin;
select plan(8);

select policies_are(
  'public', 'zeffy_reconciliations', array[]::name[],
  'zeffy_reconciliations has no policies: only the service role reaches it'
);

select table_privs_are(
  'public', 'zeffy_reconciliations', 'anon', array[]::text[],
  'visitors have no privileges on the reconciliation runs'
);

select table_privs_are(
  'public', 'zeffy_reconciliations', 'authenticated', array[]::text[],
  'members have no privileges on the reconciliation runs'
);

select table_privs_are(
  'public', 'zeffy_reconciliations', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'server code with the service role keeps the runs, and never truncates'
);

select throws_ok(
  $$
    insert into public.zeffy_reconciliations (started_at, created_from)
    values ('2026-11-29 13:00+00', '2026-11-30 13:00+00')
  $$,
  '23514', null,
  'a run asks for payments created before it started'
);

select throws_ok(
  $$
    insert into public.zeffy_reconciliations (started_at, created_from, payments_seen)
    values ('2026-11-29 13:00+00', '2026-11-26 13:00+00', -1)
  $$,
  '23514', null,
  'a run can''t have seen fewer than no payments'
);

set local role service_role;

select lives_ok(
  $$
    insert into public.zeffy_reconciliations (started_at, created_from, finished_at, payments_seen)
    values ('2026-11-29 13:00+00', '2026-11-26 13:00+00', '2026-11-29 13:00:04+00', 7)
  $$,
  'the service role records a run'
);

reset role;

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8100-000000000001", "role": "authenticated"}';

select throws_ok(
  $$ select 1 from public.zeffy_reconciliations $$,
  '42501', null,
  'a member can''t read the runs'
);

select * from finish();
rollback;
