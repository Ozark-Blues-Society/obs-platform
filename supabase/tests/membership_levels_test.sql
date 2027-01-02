-- The membership levels (op-kbou4.1, decision 0041): Artist replaces Band, and Business is no
-- longer offered. Its value has to stay in the enum, so constraints keep it out of everything that
-- decides what a member gets.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

select enum_has_labels(
  'public', 'membership_level', array['individual', 'artist', 'business', 'sponsor'],
  'the levels are Individual, Artist and Sponsor, with Business left for the mapping''s history'
);

insert into auth.users (id, email)
values ('00000000-0000-4000-8400-000000000001', 'levels@example.com');

-- Each level a member can have.
select lives_ok(
  format(
    'update public.profiles set level = %L, expires_at = now() + interval ''1 year'' where id = %L',
    level, '00000000-0000-4000-8400-000000000001'
  ),
  format('a member can be at %s', level)
)
from unnest(array['individual', 'artist', 'sponsor']) as level;

select throws_ok(
  $$ update public.profiles set level = 'business'
     where id = '00000000-0000-4000-8400-000000000001' $$,
  '23514', null, 'nobody can be given Business'
);
select throws_ok(
  $$ insert into public.payments
       (profile_id, kind, amount_cents, paid_at, level, period_end, zeffy_payment_id)
     values ('00000000-0000-4000-8400-000000000001', 'zeffy', 10000, now(), 'business',
             now() + interval '1 year', 'levels-test') $$,
  '23514', null, 'no payment gives Business'
);
select throws_ok(
  $$ insert into public.zeffy_level_mappings (campaign_id, rate_id, level)
     values ('levels-test', 'rate', 'business') $$,
  '23514', null, 'no Zeffy rate buys Business'
);
select throws_ok(
  $$ insert into public.member_files (id, title, object_path, file_name, audience, levels)
     values ('00000000-0000-4000-8400-000000000002', 'Minutes',
             '00000000-0000-4000-8400-000000000002/m.pdf', 'm.pdf', 'levels',
             '{artist,business}') $$,
  '23514', null, 'no file is for Business, alone or with other levels'
);

-- What the checks leave alone: no level at all, and files for the levels there are.
select lives_ok(
  $$ update public.profiles set level = null, expires_at = null
     where id = '00000000-0000-4000-8400-000000000001' $$,
  'an account can still have no level'
);
select lives_ok(
  $$ insert into public.member_files (id, title, object_path, file_name, audience, levels)
     values ('00000000-0000-4000-8400-000000000003', 'Minutes',
             '00000000-0000-4000-8400-000000000003/m.pdf', 'm.pdf', 'levels', '{artist,sponsor}'),
            ('00000000-0000-4000-8400-000000000004', 'Minutes for all',
             '00000000-0000-4000-8400-000000000004/m.pdf', 'm.pdf', 'members', '{}') $$,
  'a file can be for some levels, or for every member'
);

-- The seed is the rows the migration would have left: nothing at Business.
select is_empty(
  $$ select id from public.profiles where level = 'business' $$, 'no member is at Business'
);
select is_empty(
  $$ select rate_id from public.zeffy_level_mappings where level = 'business' $$,
  'no rate is mapped to Business'
);
select results_eq(
  $$ select level::text from public.zeffy_level_mappings
     where rate_id = '174f24de-2cf7-4760-8292-e40f83555c45' $$,
  array['artist'], 'the rate that was Band buys Artist'
);

select * from finish();
rollback;
