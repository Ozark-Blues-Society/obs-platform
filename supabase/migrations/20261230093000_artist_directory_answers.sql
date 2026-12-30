-- An artist's answer, when they pay, about being in the public Artist Directory (decision 0041,
-- item 5; task op-kbou4.4).
--
-- An artist says whether they want to be listed in two places: on My Account, and in a question on
-- Zeffy's membership form (lib/zeffy/directory-question.ts reads the answer from the payment). Their
-- latest word counts. The site can't tell which that is from the order it hears of them: a webhook
-- can come late, and it reads the same payment again for weeks (payment.completed after
-- payment.created, Process again, the reconciliation every night). So opted_out_as_of says when the
-- artist made the choice that stands, and an answer dates from its payment.

-- A listing there already was filled in, or opted out, on My Account. So is one an artist adds
-- later: filling it in is asking to be listed.
alter table public.artist_listings
  add column opted_out_as_of timestamptz not null default now();

comment on column public.artist_listings.opted_out is
  'The artist doesn''t want to be in the directory. They say so on My Account, or in their answer on '
  'Zeffy''s membership form (record_artist_directory_answer()).';
comment on column public.artist_listings.opted_out_as_of is
  'When the artist made the choice in opted_out: on My Account (the trigger keeps this), or when they '
  'made the payment with their answer.';

-- As in 20261230050000_artist_listings.sql, and it dates a choice made on My Account. create or
-- replace keeps its privileges, and the trigger.
create or replace function private.check_artist_listing_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if old.profile_id is distinct from (select auth.uid())
      and (
        new.act_name, new.photo_path, new.contact_email, new.contact_phone, new.website,
        new.social_links, new.opted_out
      ) is distinct from (
        old.act_name, old.photo_path, old.contact_email, old.contact_phone, old.website,
        old.social_links, old.opted_out
      )
    then
      raise exception 'only the artist can change what their listing says'
        using errcode = '42501';
    end if;
    if new.hidden_at is distinct from old.hidden_at and not private.has_role('admin') then
      raise exception 'only administrators can hide or show a listing' using errcode = '42501';
    end if;
    if new.opted_out is distinct from old.opted_out then
      new.opted_out_as_of := now();
    end if;
  end if;

  -- Whoever hides it is on record, at the time it happened, whatever the request says.
  if new.hidden_at is null then
    new.hidden_by := null;
  elsif old.hidden_at is null then
    new.hidden_at := now();
    new.hidden_by := (select auth.uid());
  else
    new.hidden_at := old.hidden_at;
  end if;
  return new;
end;
$$;

-- Records the answer an Artist gave with a payment the site has applied, and returns whether they're
-- opted out now (null: they have no listing, or it isn't an applied Artist payment). It changes
-- nothing when the artist has made a later choice, or when the payment renews a subscription: Zeffy
-- doesn't say whether a renewal repeats the answers given at the first checkout, and a year-old
-- answer mustn't undo what the artist chose since.
create function public.record_artist_directory_answer(
  p_zeffy_payment_id text,
  p_opted_out boolean
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
begin
  select * into v_payment
  from public.payments as pay
  where pay.zeffy_payment_id = p_zeffy_payment_id
    and pay.level = 'artist'
    and pay.period_end is not null
    and pay.profile_id is not null;
  if not found then
    return null;
  end if;

  if not exists (
    select 1
    from public.payments as earlier
    where earlier.profile_id = v_payment.profile_id
      and earlier.paid_at < v_payment.paid_at
      and earlier.zeffy_details #>> '{recurring,subscription_id}'
        = v_payment.zeffy_details #>> '{recurring,subscription_id}'
  ) then
    insert into public.artist_listings as listing (profile_id, opted_out, opted_out_as_of)
    values (v_payment.profile_id, p_opted_out, v_payment.paid_at)
    on conflict (profile_id) do update
    set opted_out = excluded.opted_out, opted_out_as_of = excluded.opted_out_as_of
    where listing.opted_out_as_of <= excluded.opted_out_as_of;
  end if;

  return (
    select listing.opted_out
    from public.artist_listings as listing
    where listing.profile_id = v_payment.profile_id
  );
end;
$$;

-- For server code only (lib/zeffy/payment-store.ts), with the three columns it works on: never what
-- the listing says, nor hidden_at, which the trigger guards against signed-in people only.
revoke all on function public.record_artist_directory_answer(text, boolean)
  from public, anon, authenticated;
grant execute on function public.record_artist_directory_answer(text, boolean) to service_role;
grant
  select (profile_id, opted_out, opted_out_as_of),
  insert (profile_id, opted_out, opted_out_as_of),
  update (opted_out, opted_out_as_of)
  on table public.artist_listings to service_role;
