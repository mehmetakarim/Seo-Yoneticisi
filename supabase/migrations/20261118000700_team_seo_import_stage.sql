create table public.team_seo_imports (
  workspace_id uuid not null references public.workspaces(id),
  id uuid not null,
  actor uuid not null,
  payload_fingerprint text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

create table public.team_seo_import_rows (
  workspace_id uuid not null,
  import_id uuid not null,
  source text not null check (source in ('local', 'backup')),
  sku text not null check (length(trim(sku)) > 0),
  draft jsonb not null check (jsonb_typeof(draft) = 'object' and draft <> '{}'::jsonb),
  primary key (workspace_id, import_id, source, sku),
  foreign key (workspace_id, import_id) references public.team_seo_imports(workspace_id, id)
);

alter table public.team_seo_imports enable row level security;
alter table public.team_seo_import_rows enable row level security;
revoke all on public.team_seo_imports, public.team_seo_import_rows from public, anon, authenticated;
grant select on public.team_seo_imports, public.team_seo_import_rows to authenticated;
create policy read_seo_imports on public.team_seo_imports for select to authenticated
  using (team_private.can_access(workspace_id, true));
create policy read_seo_import_rows on public.team_seo_import_rows for select to authenticated
  using (team_private.can_access(workspace_id, true));

create function public.team_stage_seo_import(
  target_workspace uuid, operation_id uuid, local_rows jsonb, backup_rows jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  saved_id uuid;
  fingerprint text := md5(jsonb_build_array(local_rows, backup_rows)::text);
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'SEO import access denied' using errcode = '42501';
  end if;
  if operation_id is null or jsonb_typeof(local_rows) is distinct from 'array'
    or jsonb_typeof(backup_rows) is distinct from 'array' then
    raise exception 'Expected two SEO sources and an operation identifier' using errcode = '22023';
  end if;
  if jsonb_array_length(local_rows) + jsonb_array_length(backup_rows) = 0 then
    raise exception 'No SEO rows to stage' using errcode = '22023';
  end if;

  insert into public.team_seo_imports (workspace_id, id, actor, payload_fingerprint)
  values (target_workspace, operation_id, actor_id, fingerprint)
  on conflict on constraint team_seo_imports_pkey do nothing
  returning id into saved_id;
  if not found then
    select batch.id into saved_id from public.team_seo_imports batch
    where batch.workspace_id = target_workspace and batch.id = operation_id
      and batch.actor = actor_id and batch.payload_fingerprint = fingerprint;
    if saved_id is null then
      raise exception 'Operation identifier belongs to a different import' using errcode = '22023';
    end if;
    return saved_id;
  end if;

  insert into public.team_seo_import_rows (workspace_id, import_id, source, sku, draft)
  select target_workspace, saved_id, input.source, input.sku, input.draft
  from (
    select 'local' as source, row.sku, row.draft from jsonb_to_recordset(local_rows) as row(sku text, draft jsonb)
    union all
    select 'backup', row.sku, row.draft from jsonb_to_recordset(backup_rows) as row(sku text, draft jsonb)
  ) input;
  return saved_id;
end;
$$;

revoke all on function public.team_stage_seo_import(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.team_stage_seo_import(uuid, uuid, jsonb, jsonb) to authenticated;
