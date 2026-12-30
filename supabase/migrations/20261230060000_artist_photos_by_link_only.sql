-- Artists' photos reach everyone else only through links the site makes (decision 0041; task
-- op-kbou4.2).
--
-- 20261230050000_artist_listings.sql let anyone who reads a listing in the Artist Directory see its
-- photo in Storage, as for the classifieds. Whoever may see an object may also sign a link to it,
-- for as long as they like, and the link goes on working after the artist opts out, the membership
-- ends or an administrator hides the listing. A classifieds photo is deleted with its listing; an
-- artist's stays. So only the site's server makes the links, short-lived ones, to the photos of
-- listings it has read as the person looking (README, "Artist listings").
--
-- Artists still see their own photos: the classifieds' policy shows members their own folder.
drop policy "Anyone sees the photos of artist listings they can read" on storage.objects;

-- Postgres keeps 63 characters of a name, and this one had 65.
alter policy "Members read the directory and their own; administrators read a"
  on public.artist_listings
  rename to "Members read the directory and their own; admins read all";
