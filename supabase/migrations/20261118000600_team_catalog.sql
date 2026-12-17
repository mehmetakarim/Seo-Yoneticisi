create table public.team_catalog (
  workspace_id uuid not null references public.workspaces(id),
  sku text not null check (length(trim(sku)) > 0),
  name text not null check (length(trim(name)) > 0),
  facts jsonb not null check (jsonb_typeof(facts) = 'object'),
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, sku)
);

create table public.team_catalog_state (
  workspace_id uuid primary key references public.workspaces(id),
  revision bigint not null check (revision > 0),
  updated_at timestamptz not null default now()
);

create table public.team_product_seo (
  workspace_id uuid not null,
  sku text not null,
  draft jsonb not null check (jsonb_typeof(draft) = 'object'),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, sku),
  foreign key (workspace_id, sku) references public.team_catalog(workspace_id, sku)
);

alter table public.team_catalog enable row level security;
alter table public.team_catalog_state enable row level security;
alter table public.team_product_seo enable row level security;
revoke all on public.team_catalog, public.team_catalog_state, public.team_product_seo from public, anon, authenticated;
grant select on public.team_catalog, public.team_catalog_state, public.team_product_seo to authenticated;
create policy read_catalog on public.team_catalog for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy read_catalog_state on public.team_catalog_state for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy read_product_seo on public.team_product_seo for select to authenticated
  using (team_private.can_access(workspace_id, false));

-- A feed runner submits one complete snapshot at the last revision it read.
-- Missing products become inactive, preserving their SEO state and SKU references.
create function public.team_replace_catalog(
  target_workspace uuid, expected_revision bigint, products jsonb
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  next_revision bigint;
begin
  if jsonb_typeof(products) is distinct from 'array' then
    raise exception 'Catalog must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(products) = 0 or exists (
    select 1 from jsonb_to_recordset(products) as product(sku text, name text, facts jsonb)
    where nullif(trim(product.sku), '') is null or nullif(trim(product.name), '') is null
      or jsonb_typeof(product.facts) is distinct from 'object'
  ) then
    raise exception 'Catalog must contain valid products' using errcode = '22023';
  end if;

  if expected_revision is null then
    insert into public.team_catalog_state as state (workspace_id, revision)
    values (target_workspace, 1) on conflict (workspace_id) do nothing
    returning state.revision into next_revision;
  else
    update public.team_catalog_state state set revision = state.revision + 1, updated_at = now()
    where state.workspace_id = target_workspace and state.revision = expected_revision
    returning state.revision into next_revision;
  end if;
  if next_revision is null then
    raise exception 'Catalog revision conflict' using errcode = '40001';
  end if;

  insert into public.team_catalog as catalog (workspace_id, sku, name, facts)
  select target_workspace, trim(product.sku), trim(product.name), product.facts
  from jsonb_to_recordset(products) as product(sku text, name text, facts jsonb)
  on conflict (workspace_id, sku) do update
    set name = excluded.name, facts = excluded.facts, active = true, updated_at = now()
    where not catalog.active or (catalog.name, catalog.facts) is distinct from (excluded.name, excluded.facts);

  update public.team_catalog catalog set active = false, updated_at = now()
  where catalog.workspace_id = target_workspace and catalog.active and not exists (
    select 1 from jsonb_to_recordset(products) as product(sku text) where trim(product.sku) = catalog.sku
  );
  return next_revision;
end;
$$;

revoke all on function public.team_replace_catalog(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.team_replace_catalog(uuid, bigint, jsonb) to service_role;
grant select on public.team_catalog_state to service_role;
