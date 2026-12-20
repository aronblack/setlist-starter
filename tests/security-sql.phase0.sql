-- Run ONLY on a disposable local Supabase database, as postgres, after
-- applying the baseline and 202612190001_emergency_rls_containment.sql.
-- All fixtures, successful mutations and test helper functions are rolled
-- back. A failure aborts the transaction; psql -v ON_ERROR_STOP=1 is advised.
-- This uses actual anon/authenticated PostgreSQL roles and auth.uid(), not
-- a mocked authorization predicate. It does not test live PostgREST/auth.

begin;

-- User IDs / list IDs / item IDs are fixture-specific to this test.
insert into auth.users (id, aud, role, email)
values
  ('01000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'phase0-owner@example.invalid'),
  ('01000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'phase0-editor@example.invalid'),
  ('01000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'phase0-viewer@example.invalid'),
  ('01000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'phase0-other@example.invalid');

insert into public.profiles (id, display_name)
values ('01000000-0000-4000-8000-000000000001', 'Owner fixture')
on conflict (id) do nothing;

insert into public.setlists (id, owner_id, title, is_public)
values
  ('02000000-0000-4000-8000-000000000001', '01000000-0000-4000-8000-000000000001', 'Private fixture', false),
  ('02000000-0000-4000-8000-000000000002', '01000000-0000-4000-8000-000000000001', 'Public fixture', true),
  ('02000000-0000-4000-8000-000000000003', '01000000-0000-4000-8000-000000000004', 'Other public fixture', true);

insert into public.setlist_items (id, setlist_id, position, song_title)
values
  ('03000000-0000-4000-8000-000000000001', '02000000-0000-4000-8000-000000000001', 0, 'Private track'),
  ('03000000-0000-4000-8000-000000000002', '02000000-0000-4000-8000-000000000002', 0, 'Public track'),
  ('03000000-0000-4000-8000-000000000003', null, 0, 'Orphan fixture');

insert into public.setlist_collaborators (setlist_id, user_id, role)
values
  ('02000000-0000-4000-8000-000000000001', '01000000-0000-4000-8000-000000000002', 'editor'),
  ('02000000-0000-4000-8000-000000000001', '01000000-0000-4000-8000-000000000003', 'viewer');

-- Anonymous users can see public records, but not private/orphaned items,
-- private parents, profiles or collaborator memberships.
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
begin
  if auth.uid() is not null then raise exception 'Anon fixture has authenticated identity'; end if;
  if exists(select 1 from public.setlists where id = '02000000-0000-4000-8000-000000000001')
    then raise exception 'Anon can read private parent'; end if;
  if not exists(select 1 from public.setlists where id = '02000000-0000-4000-8000-000000000002')
    then raise exception 'Anon cannot read public parent'; end if;
  if exists(select 1 from public.setlist_items where id in ('03000000-0000-4000-8000-000000000001', '03000000-0000-4000-8000-000000000003'))
    then raise exception 'Anon can read private/orphan item'; end if;
  if not exists(select 1 from public.setlist_items where id = '03000000-0000-4000-8000-000000000002')
    then raise exception 'Anon cannot read public item'; end if;
  if exists(select 1 from public.profiles where id = '01000000-0000-4000-8000-000000000001')
    then raise exception 'Anon can read profile'; end if;
  if exists(select 1 from public.setlist_collaborators where setlist_id = '02000000-0000-4000-8000-000000000001')
    then raise exception 'Anon can read membership'; end if;
  begin
    insert into public.setlist_items (setlist_id, position, song_title)
    values ('02000000-0000-4000-8000-000000000002', 1, 'Unauthorized insertion');
    raise exception 'Anon can add to public setlist';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;

-- Editors, viewers and unrelated authenticated users are each deliberately
-- denied private access and mutations until collaborative editing is built.
set local role authenticated;

do $$
declare
  actor uuid;
  affected integer;
begin
  foreach actor in array array[
    '01000000-0000-4000-8000-000000000002'::uuid,
    '01000000-0000-4000-8000-000000000003'::uuid,
    '01000000-0000-4000-8000-000000000004'::uuid
  ] loop
    perform set_config('request.jwt.claim.sub', actor::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated')::text, true);
    if auth.uid() is distinct from actor then raise exception 'Incorrect authenticated fixture identity'; end if;
    if exists(select 1 from public.setlists where id = '02000000-0000-4000-8000-000000000001')
      then raise exception 'Non-owner can read private parent: %', actor; end if;
    if exists(select 1 from public.setlist_items where id = '03000000-0000-4000-8000-000000000001')
      then raise exception 'Non-owner can read private item: %', actor; end if;
    if not exists(select 1 from public.setlist_items where id = '03000000-0000-4000-8000-000000000002')
      then raise exception 'Non-owner cannot read public item: %', actor; end if;
    if exists(select 1 from public.setlist_collaborators where setlist_id = '02000000-0000-4000-8000-000000000001')
      then raise exception 'Non-owner can read private membership: %', actor; end if;
    if exists(select 1 from public.profiles where id = '01000000-0000-4000-8000-000000000001')
      then raise exception 'Non-owner can read profile: %', actor; end if;
    update public.setlist_items set song_title = 'Unauthorized edit'
      where id in ('03000000-0000-4000-8000-000000000001', '03000000-0000-4000-8000-000000000002');
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Non-owner edited items: %', actor; end if;
    delete from public.setlist_items
      where id in ('03000000-0000-4000-8000-000000000001', '03000000-0000-4000-8000-000000000002');
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Non-owner deleted items: %', actor; end if;
    update public.setlists set title = 'Unauthorized parent edit'
      where id = '02000000-0000-4000-8000-000000000002';
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Non-owner updated public parent: %', actor; end if;
    begin
      insert into public.setlist_items (setlist_id, position, song_title)
      values ('02000000-0000-4000-8000-000000000001', 1, 'Unauthorized private insertion');
      raise exception 'Non-owner inserted private item: %', actor;
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.setlist_items (setlist_id, position, song_title)
      values ('02000000-0000-4000-8000-000000000002', 1, 'Unauthorized public insertion');
      raise exception 'Non-owner inserted public item: %', actor;
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.favorites (user_id, setlist_id)
      values (actor, '02000000-0000-4000-8000-000000000001');
      raise exception 'Non-owner created favorite for unseen list: %', actor;
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$$;

-- Owners retain authorized operations and read access. Drafts newly inserted
-- without visibility must be private. Ownership cannot be reassigned, and
-- even an authorized item cannot be moved to someone else's list.
select set_config('request.jwt.claim.sub', '01000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"01000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$
declare
  created_id uuid;
  item_id uuid;
  draft_public boolean;
  affected integer;
begin
  if not exists(select 1 from public.setlists where id = '02000000-0000-4000-8000-000000000001')
    then raise exception 'Owner cannot read own setlist'; end if;
  if not exists(select 1 from public.setlist_items where id = '03000000-0000-4000-8000-000000000001')
    then raise exception 'Owner cannot read own item'; end if;
  if (select count(*) from public.setlist_collaborators where setlist_id = '02000000-0000-4000-8000-000000000001') <> 2
    then raise exception 'Owner cannot inspect existing memberships'; end if;
  if not exists(select 1 from public.profiles where id = auth.uid())
    then raise exception 'Owner cannot read own profile'; end if;

  insert into public.setlists (owner_id, title) values (auth.uid(), 'Private by default fixture')
    returning id, is_public into created_id, draft_public;
  if draft_public is distinct from false then raise exception 'New draft is not private'; end if;
  update public.setlists set title = 'Updated fixture' where id = created_id;
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Owner cannot update own setlist'; end if;

  insert into public.setlist_items (setlist_id, position, song_title)
    values (created_id, 0, 'Owner-created track') returning id into item_id;
  update public.setlist_items set song_title = 'Updated owner-created track' where id = item_id;
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Owner cannot update own item'; end if;

  begin
    update public.setlist_items set setlist_id = '02000000-0000-4000-8000-000000000003' where id = item_id;
    raise exception 'Owner can move an item into another users list';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.setlists set owner_id = '01000000-0000-4000-8000-000000000004' where id = created_id;
    raise exception 'Owner can reassign list ownership';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.setlist_collaborators (setlist_id, user_id, role)
    values (created_id, '01000000-0000-4000-8000-000000000002', 'editor');
    raise exception 'Collaboration mutation unexpectedly enabled';
  exception when insufficient_privilege then null;
  end;

  insert into public.favorites (user_id, setlist_id) values (auth.uid(), '02000000-0000-4000-8000-000000000002');
  if not exists(select 1 from public.favorites where user_id = auth.uid() and setlist_id = '02000000-0000-4000-8000-000000000002')
    then raise exception 'Owner cannot favorite a visible setlist'; end if;

  delete from public.setlist_items where id = item_id;
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Owner cannot delete own item'; end if;
  delete from public.setlists where id = created_id;
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Owner cannot delete own setlist'; end if;
end
$$;

reset role;
rollback;
