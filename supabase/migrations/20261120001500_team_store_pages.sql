create table public.team_store_pages (
  workspace_id uuid not null references public.workspaces(id),
  kind text not null check (kind in ('category', 'brand', 'blog')),
  remote_id bigint not null check (remote_id > 0),
  details jsonb not null check (jsonb_typeof(details) = 'object'),
  revision integer not null default 1 check (revision >= 1),
  primary key (workspace_id, kind, remote_id)
);

alter table public.team_store_pages enable row level security;
revoke all on public.team_store_pages from public, anon, authenticated;
grant select on public.team_store_pages to authenticated;
create policy read_store_pages on public.team_store_pages for select to authenticated
  using (team_private.can_access(workspace_id, false));

create table team_private.store_page_draft_receipts (
  workspace_id uuid not null references public.workspaces(id),
  operation_id uuid not null,
  actor uuid not null,
  payload_hash bytea not null,
  result_revision integer not null,
  primary key (workspace_id, operation_id)
);
alter table team_private.store_page_draft_receipts enable row level security;
revoke all on team_private.store_page_draft_receipts from public, anon, authenticated;

create function public.team_patch_store_page_draft(
  target_workspace uuid, target_kind text, target_id bigint, operation_id uuid,
  expected_revision integer, changes jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  next_revision integer := expected_revision + 1;
  fingerprint bytea := sha256(convert_to(jsonb_build_array(target_kind, target_id, expected_revision, changes)::text,'UTF8'));
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Store page draft write access denied' using errcode = '42501';
  end if;
  if operation_id is null or expected_revision is null or expected_revision < 1
    or jsonb_typeof(changes) is distinct from 'object' or changes = '{}'::jsonb or pg_column_size(changes) > 500000 then
    raise exception 'Invalid store page draft' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(changes) f where f.key not in
    ('draft_page_title','draft_meta_description','draft_target_keyword','draft_showcase','draft_at','draft_model')
    or jsonb_typeof(f.value) <> 'string') then
    raise exception 'Unsupported draft fields' using errcode = '22023';
  end if;
  insert into team_private.store_page_draft_receipts values (target_workspace, operation_id, auth.uid(), fingerprint, next_revision)
  on conflict do nothing;
  if not found then
    select r.result_revision into next_revision from team_private.store_page_draft_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_patch_store_page_draft.operation_id
      and r.actor = auth.uid() and r.payload_hash = fingerprint;
    if not found then raise exception 'Operation identifier already used' using errcode = '22023'; end if;
    return next_revision;
  end if;
  update public.team_store_pages set details = details || changes, revision = next_revision
  where workspace_id = target_workspace and kind = target_kind and remote_id = target_id and revision = expected_revision;
  if not found then raise exception 'Store page draft changed' using errcode = 'PT409'; end if;
  return next_revision;
end;
$$;

revoke all on function public.team_patch_store_page_draft(uuid,text,bigint,uuid,integer,jsonb) from public, anon;
grant execute on function public.team_patch_store_page_draft(uuid,text,bigint,uuid,integer,jsonb) to authenticated;

create function public.team_record_store_page(
  target_workspace uuid, target_kind text, target_id bigint, facts jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare result integer;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Store page write access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(facts) is distinct from 'object' or facts = '{}'::jsonb or pg_column_size(facts) > 1000000
    or exists (select 1 from jsonb_each(facts) f where case
      when f.key = 'status' then f.value not in ('0'::jsonb, '1'::jsonb)
      when f.key = 'showcase_content' then jsonb_typeof(f.value) not in ('string', 'null')
      when f.key in ('slug','name','page_title','meta_description','target_keyword','pushed_at') then jsonb_typeof(f.value) <> 'string'
      else true end) then
    raise exception 'Invalid store page facts' using errcode = '22023';
  end if;

  update public.team_store_pages set details = details || facts
  where workspace_id = target_workspace and kind = target_kind and remote_id = target_id
  returning revision into result;
  if found then return result; end if;
  if coalesce(trim(facts->>'name'), '') = '' or not (facts ? 'slug') or not (facts ? 'status') then
    raise exception 'Store page is missing' using errcode = 'PT409';
  end if;
  insert into public.team_store_pages (workspace_id, kind, remote_id, details)
  values (target_workspace, target_kind, target_id,
    '{"page_title":"","meta_description":"","target_keyword":"","showcase_content":null,"draft_page_title":"","draft_meta_description":"","draft_target_keyword":"","draft_showcase":"","draft_model":"","draft_at":"","pushed_at":"","queries":[],"impressions":0,"clicks":0}'::jsonb || facts)
  on conflict (workspace_id, kind, remote_id) do update set details = team_store_pages.details || facts
  returning revision into result;
  return result;
end;
$$;

revoke all on function public.team_record_store_page(uuid,text,bigint,jsonb) from public, anon;
grant execute on function public.team_record_store_page(uuid,text,bigint,jsonb) to authenticated;

create function public.team_record_store_inventory(target_workspace uuid, inventory jsonb)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare page record;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Store inventory write access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(inventory) is distinct from 'array' or jsonb_array_length(inventory) > 5000 then
    raise exception 'Invalid store inventory' using errcode = '22023';
  end if;
  for page in select * from jsonb_to_recordset(inventory) as item(kind text, remote_id bigint, facts jsonb)
  loop
    perform public.team_record_store_page(target_workspace, page.kind, page.remote_id, page.facts - 'pushed_at');
  end loop;
  return jsonb_array_length(inventory);
end;
$$;

revoke all on function public.team_record_store_inventory(uuid,jsonb) from public, anon;
grant execute on function public.team_record_store_inventory(uuid,jsonb) to authenticated;
