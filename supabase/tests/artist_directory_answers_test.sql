-- An Artist's answer on Zeffy's membership form about the public Artist Directory (decision 0041,
-- item 5; task op-kbou4.4): record_artist_directory_answer(), and artist_listings.opted_out_as_of,
-- which decides between that answer and what the artist chooses on My Account. The latest choice
-- counts, in whatever order the site hears of them. artist_listings_test.sql has the rest of the
-- table's rules.
--
-- The test users are created here, inside the transaction. Their ids start
-- 00000000-0000-4000-8b30-. A payment is named for its member and what it is: 'pay-01-first'.
begin;
select plan(34);

create function pg_temp.member(n text)
returns uuid
language sql
immutable
as $$ select ('00000000-0000-4000-8b30-0000000000' || n)::uuid; $$;

insert into auth.users (id, email)
select pg_temp.member(n), 'test.answer' || n || '@example.com'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10']) as n;
update public.profiles set level = 'artist', expires_at = now() + interval '30 days'
where id::text like '00000000-0000-4000-8b30-%';
insert into public.user_roles (profile_id, role) values (pg_temp.member('09'), 'admin');

-- now() is the transaction's start, so what an artist does on My Account below happens then.
insert into public.payments (
  zeffy_payment_id, profile_id, kind, amount_cents, currency, paid_at, level, period_end,
  zeffy_details
)
select
  'pay-' || n || '-' || name, pg_temp.member(n), 'zeffy', 5000, 'usd', now() + paid, level::public.membership_level,
  case when applied then now() + interval '1 year' end,
  jsonb_build_object('recurring', case
    when subscription is not null then jsonb_build_object('subscription_id', subscription)
  end)
from (
  values
    ('01', 'first', interval '-3 days', 'artist', true, null),
    ('01', 'later', interval '3 days', 'artist', true, null),
    ('02', 'older', interval '-3 days', 'artist', true, null),
    ('02', 'newer', interval '-2 days', 'artist', true, null),
    -- A yearly subscription, its renewal, and a new subscription.
    ('03', 'first', interval '-2 years', 'artist', true, 'subscription-1'),
    ('03', 'renewal', interval '1 day', 'artist', true, 'subscription-1'),
    ('03', 'joined-again', interval '2 days', 'artist', true, 'subscription-2'),
    ('04', 'individual', interval '-3 days', 'individual', true, null),
    ('04', 'on-the-review-list', interval '-3 days', 'artist', false, null),
    ('04', 'of-nobody', interval '-3 days', 'artist', true, null),
    ('05', 'first', interval '-3 days', 'artist', true, null),
    ('06', 'first', interval '1 day', 'artist', true, null),
    ('07', 'first', interval '-3 days', 'artist', true, null),
    ('10', 'first', interval '-3 days', 'artist', true, null),
    -- A renewal that comes after the account of the first payment was deleted: it makes a new one.
    ('08', 'first', interval '-1 year', 'artist', true, 'subscription-3'),
    ('08', 'renewal', interval '-3 days', 'artist', true, 'subscription-3')
) as p (n, name, paid, level, applied, subscription);

update public.payments set profile_id = null
where zeffy_payment_id in ('pay-08-first', 'pay-04-of-nobody');

-- What's on record for a member: their choice, and when they made it.
create function pg_temp.choice(n text)
returns text
language sql
as $$
  select case when opted_out then 'out' else 'in' end || ', ' || case
    when opted_out_as_of = now() then 'on My Account'
    else (
      select 'with ' || zeffy_payment_id from public.payments
      where payments.profile_id = artist_listings.profile_id and paid_at = opted_out_as_of
    )
  end
  from public.artist_listings
  where profile_id = pg_temp.member(n);
$$;

select ok(
  not has_function_privilege(role, 'public.record_artist_directory_answer(text, boolean)', 'EXECUTE'),
  role || ' can''t record an answer'
)
from unnest(array['anon', 'authenticated']) as role;

-- An answer at payment, and a choice on My Account after it

set local role service_role;
select is(
  public.record_artist_directory_answer('pay-01-first', true), true,
  'an Artist who says no when they pay is opted out'
);
reset role;
select is(pg_temp.choice('01'), 'out, with pay-01-first', 'as of their payment');
select results_eq(
  $$
    select
      num_nonnulls(
        act_name, photo_path, contact_email, contact_phone, website, social_links, hidden_at
      ),
      ready
    from public.artist_listings where profile_id = pg_temp.member('01')
  $$,
  $$ values (0, false) $$,
  'with nothing in the listing yet'
);

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b30-000000000001", "role": "authenticated"}';
update public.artist_listings set opted_out = false where profile_id = pg_temp.member('01');
reset role;
select is(
  pg_temp.choice('01'), 'in, on My Account', 'they opt back in on My Account, as of that moment'
);

set local role service_role;
select is(
  public.record_artist_directory_answer('pay-01-first', true), false,
  'the same payment read again changes nothing: they chose later'
);
select is(
  public.record_artist_directory_answer('pay-01-later', true), true,
  'an answer with a payment they make after that counts'
);
reset role;
select is(pg_temp.choice('01'), 'out, with pay-01-later', 'as of that payment');

-- And the other way round: yes when they pay, then an opt-out on My Account

set local role service_role;
select is(
  public.record_artist_directory_answer('pay-10-first', false), false,
  'an Artist says yes when they pay'
);
reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b30-000000000010", "role": "authenticated"}';
update public.artist_listings set opted_out = true where profile_id = pg_temp.member('10');
reset role;
set local role service_role;
select is(
  public.record_artist_directory_answer('pay-10-first', false), true,
  'once they opt out on My Account, the same payment read again doesn''t put them back'
);
reset role;
select is(pg_temp.choice('10'), 'out, on My Account', 'they stay out, as of that moment');

-- Two payments, heard of in the wrong order

set local role service_role;
select is(
  public.record_artist_directory_answer('pay-02-newer', false), false,
  'an Artist who says yes isn''t opted out'
);
select is(
  public.record_artist_directory_answer('pay-02-older', true), false,
  'an older payment''s answer that comes late changes nothing'
);
reset role;
select is(pg_temp.choice('02'), 'in, with pay-02-newer', 'the newer payment''s answer stands');
set local role service_role;
select is(
  public.record_artist_directory_answer('pay-02-newer', true), true,
  'and when that answer is corrected in Zeffy, the correction counts'
);
reset role;

-- A yearly subscription renews by itself

set local role service_role;
select is(
  public.record_artist_directory_answer('pay-03-first', true), true,
  'the first payment of a subscription has the artist''s answer'
);
reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b30-000000000003", "role": "authenticated"}';
update public.artist_listings set opted_out = false where profile_id = pg_temp.member('03');
reset role;
set local role service_role;
select is(
  public.record_artist_directory_answer('pay-03-renewal', true), false,
  'its renewals only repeat it, so they don''t undo what the artist chose since'
);
reset role;
select is(pg_temp.choice('03'), 'in, on My Account', 'and their choice keeps its date');
set local role service_role;
select is(
  public.record_artist_directory_answer('pay-03-joined-again', true), true,
  'a new subscription asks them again'
);
select is(
  public.record_artist_directory_answer('pay-08-renewal', true), true,
  'a renewal has all there is to go by for a member whose earlier account was deleted'
);

-- Only an Artist payment the site has applied

select is(
  public.record_artist_directory_answer('pay-04-' || payment, true), null, 'no answer from ' || about
)
from (
  values
    ('individual', 'an Individual payment'),
    ('on-the-review-list', 'a payment on the review list that hasn''t been applied'),
    ('of-nobody', 'a payment whose member''s account was deleted'),
    ('unknown', 'a payment the site doesn''t have')
) as p (payment, about);
reset role;
select is(pg_temp.choice('04'), null, 'and nothing is recorded');

-- A listing that's filled in, and one an administrator hides

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b30-000000000005", "role": "authenticated"}';
insert into public.artist_listings (act_name, website) values ('05 Act', 'https://act.example.com');
reset role;
set local role service_role;
select is(
  public.record_artist_directory_answer('pay-05-first', true), false,
  'filling in the listing is a choice too: an answer from before it changes nothing'
);
reset role;
select is(pg_temp.choice('05'), 'in, on My Account', 'they''re in the directory');

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b30-000000000006", "role": "authenticated"}';
insert into public.artist_listings (act_name, website) values ('06 Act', 'https://act.example.com');
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b30-000000000009", "role": "authenticated"}';
update public.artist_listings set hidden_at = now() where profile_id = pg_temp.member('06');
reset role;
set local role service_role;
select is(
  public.record_artist_directory_answer('pay-06-first', false), false,
  'an Artist whose listing is hidden says yes when they renew'
);
reset role;
select results_eq(
  $$
    select act_name, website, hidden_at = now(), hidden_by, ready
    from public.artist_listings where profile_id = pg_temp.member('06')
  $$,
  $$ values ('06 Act', 'https://act.example.com', true, pg_temp.member('09'), false) $$,
  'it stays hidden, and says what it said'
);

-- Who dates a choice

set local role service_role;
select is(public.record_artist_directory_answer('pay-07-first', true), true, '07 says no');
reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "00000000-0000-4000-8b30-000000000007", "role": "authenticated"}';
update public.artist_listings set act_name = '07 Act', opted_out = true
where profile_id = pg_temp.member('07');
select throws_ok(
  $$ update public.artist_listings set opted_out_as_of = '2099-01-01' $$, '42501', null,
  'an artist can''t date their choice themselves'
);
select throws_ok(
  $$ select opted_out_as_of from public.artist_listings $$, '42501', null,
  'nor read the date'
);
reset role;
select is(
  pg_temp.choice('07'), 'out, with pay-07-first',
  'filling in a listing that''s opted out leaves the choice and its date as they were'
);

select * from finish();
rollback;
