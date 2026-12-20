-- Phase 0 emergency containment. Apply AFTER supabase/sql/001_init.sql.
-- No rows are deleted, rewritten or reclassified. Existing is_public values
-- may reflect the old public-by-default behavior; review those separately.
-- This deliberately suspends collaboration (both editor and viewer) until
-- Phase 7 has an explicit authorization and invitation model.
--
-- Existing installations: inspect current pg_policies first. Unexpected
-- policy names cause this transaction to abort rather than silently leaving
-- a permissive policy active or deleting custom access rules.

begin;

do $$
declare
  unexpected_policies text;
begin
  select string_agg(format('%I.%I: %I', schemaname, tablename, policyname), ', ')
    into unexpected_policies
  from pg_policies
  where schemaname = 'public'
    and tablename in ('setlists', 'setlist_items', 'favorites', 'setlist_collaborators', 'profiles')
    and not (
      (tablename = 'setlists' and policyname in ('setlists public read', 'setlists owner insert', 'setlists owner update', 'setlists owner delete'))
      or (tablename = 'setlist_items' and policyname in ('items select', 'items insert permitted', 'items update permitted', 'items delete permitted'))
      or (tablename = 'favorites' and policyname in ('favorites self', 'favorites self read', 'favorites self insert', 'favorites self update', 'favorites self delete'))
      or (tablename = 'setlist_collaborators' and policyname in ('collaborators owner manage', 'collaborators owner read'))
      or (tablename = 'profiles' and policyname in ('profiles self read', 'profiles self insert', 'profiles self update'))
    );
  if unexpected_policies is not null then
    raise exception 'Review unexpected policies before applying Phase 0 containment: %', unexpected_policies;
  end if;
end
$$;

alter table public.setlists enable row level security;
alter table public.setlist_items enable row level security;
alter table public.favorites enable row level security;
alter table public.setlist_collaborators enable row level security;
alter table public.profiles enable row level security;

-- New drafts must be private unless explicitly published. No existing rows
-- are changed because there is no reliable signal of publication intent.
alter table public.setlists alter column is_public set default false;

-- No reference to setlist_collaborators from the parent policy: the policy
-- dependency graph is now acyclic.
drop policy if exists "setlists public read" on public.setlists;
create policy "setlists public read" on public.setlists
  for select to anon, authenticated
  using (is_public or owner_id = (select auth.uid()));

drop policy if exists "setlists owner insert" on public.setlists;
create policy "setlists owner insert" on public.setlists
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "setlists owner update" on public.setlists;
create policy "setlists owner update" on public.setlists
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "setlists owner delete" on public.setlists;
create policy "setlists owner delete" on public.setlists
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- An item is visible only if its parent is visible under the parent RLS.
-- Null or missing parents are therefore never made public.
drop policy if exists "items select" on public.setlist_items;
create policy "items select" on public.setlist_items
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.setlists s
      where s.id = setlist_items.setlist_id
        and (s.is_public or s.owner_id = (select auth.uid()))
    )
  );

drop policy if exists "items insert permitted" on public.setlist_items;
create policy "items insert permitted" on public.setlist_items
  for insert to authenticated
  with check (
    exists (
      select 1 from public.setlists s
      where s.id = setlist_items.setlist_id
        and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "items update permitted" on public.setlist_items;
create policy "items update permitted" on public.setlist_items
  for update to authenticated
  using (
    exists (
      select 1 from public.setlists s
      where s.id = setlist_items.setlist_id
        and s.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.setlists s
      where s.id = setlist_items.setlist_id
        and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "items delete permitted" on public.setlist_items;
create policy "items delete permitted" on public.setlist_items
  for delete to authenticated
  using (
    exists (
      select 1 from public.setlists s
      where s.id = setlist_items.setlist_id
        and s.owner_id = (select auth.uid())
    )
  );

-- Preserve collaborator rows but deny ordinary-client inserts/updates/deletes
-- until the invitation and role model is explicitly implemented. Owners can
-- inspect existing membership records. Editors and viewers have no additional
-- access beyond that of any public visitor.
drop policy if exists "collaborators owner manage" on public.setlist_collaborators;
drop policy if exists "collaborators owner read" on public.setlist_collaborators;
create policy "collaborators owner read" on public.setlist_collaborators
  for select to authenticated
  using (
    exists (
      select 1 from public.setlists s
      where s.id = setlist_collaborators.setlist_id
        and s.owner_id = (select auth.uid())
    )
  );

-- Favorites belong to the logged-in user. A new or changed favorite must
-- reference a visible list. Old favorites can be read/deleted by their owner.
drop policy if exists "favorites self" on public.favorites;
drop policy if exists "favorites self read" on public.favorites;
drop policy if exists "favorites self insert" on public.favorites;
drop policy if exists "favorites self update" on public.favorites;
drop policy if exists "favorites self delete" on public.favorites;

create policy "favorites self read" on public.favorites
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "favorites self insert" on public.favorites
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.setlists s where s.id = favorites.setlist_id)
  );
create policy "favorites self update" on public.favorites
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.setlists s where s.id = favorites.setlist_id)
  );
create policy "favorites self delete" on public.favorites
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- No public profile API exists yet. Restrict profiles to the user until
-- Phase 6 defines an explicit public projection of non-sensitive fields.
drop policy if exists "profiles self read" on public.profiles;
drop policy if exists "profiles self insert" on public.profiles;
drop policy if exists "profiles self update" on public.profiles;

create policy "profiles self read" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));
create policy "profiles self insert" on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));
create policy "profiles self update" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

commit;
