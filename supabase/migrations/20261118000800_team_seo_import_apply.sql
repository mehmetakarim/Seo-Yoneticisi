create table team_private.seo_apply_receipts (
  workspace_id uuid not null references public.workspaces(id),
  operation_id uuid not null,
  import_id uuid not null,
  actor uuid not null,
  sku text not null,
  source text not null,
  expected_revision integer,
  applied_revision integer not null,
  previous_draft jsonb,
  primary key (workspace_id, operation_id)
);
alter table team_private.seo_apply_receipts enable row level security;
revoke all on team_private.seo_apply_receipts from public, anon, authenticated;

create function public.team_apply_seo_import(
  target_workspace uuid, operation_id uuid, target_import uuid, target_sku text,
  source_choice text, expected_revision integer
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  chosen_draft jsonb;
  prior_value jsonb;
  saved_revision integer := coalesce(expected_revision + 1, 1);
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'SEO import access denied' using errcode = '42501';
  end if;
  if source_choice is null or source_choice not in ('local', 'backup')
    or (expected_revision is not null and expected_revision < 1) then
    raise exception 'Invalid SEO import selection' using errcode = '22023';
  end if;
  insert into team_private.seo_apply_receipts
    (workspace_id, operation_id, import_id, actor, sku, source, expected_revision, applied_revision)
  values (target_workspace, operation_id, target_import, auth.uid(), target_sku,
    source_choice, expected_revision, saved_revision)
  on conflict on constraint seo_apply_receipts_pkey do nothing;
  if not found then
    select r.applied_revision into saved_revision from team_private.seo_apply_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_apply_seo_import.operation_id
      and r.actor = auth.uid() and r.import_id = target_import and r.sku = target_sku
      and r.source = source_choice and r.expected_revision is not distinct from team_apply_seo_import.expected_revision;
    if saved_revision is null then
      raise exception 'Operation identifier belongs to a different selection' using errcode = '22023';
    end if;
    return saved_revision;
  end if;

  select staged.draft into chosen_draft from public.team_seo_import_rows staged
  where staged.workspace_id = target_workspace and staged.import_id = target_import
    and staged.sku = target_sku and staged.source = source_choice;
  if not found then
    raise exception 'Selected SEO source not found in this workspace' using errcode = '22023';
  end if;
  -- Serialize with feed publication for this SKU. Preserve unmatched and inactive staged rows.
  perform 1 from public.team_catalog catalog where catalog.workspace_id = target_workspace
    and catalog.sku = target_sku and catalog.active for update;
  if not found then
    raise exception 'Catalog product is missing or inactive' using errcode = '22023';
  end if;

  if expected_revision is null then
    insert into public.team_product_seo (workspace_id, sku, draft)
    values (target_workspace, target_sku, chosen_draft)
    on conflict (workspace_id, sku) do nothing;
  else
    select seo.draft into prior_value from public.team_product_seo seo
    where seo.workspace_id = target_workspace and seo.sku = target_sku and seo.revision = expected_revision
    for update;
    update public.team_product_seo seo set draft = chosen_draft,
      revision = saved_revision, updated_at = now()
    where seo.workspace_id = target_workspace and seo.sku = target_sku and seo.revision = expected_revision;
  end if;
  if not found then
    raise exception 'SEO revision conflict' using errcode = 'PT409';
  end if;
  update team_private.seo_apply_receipts receipt set previous_draft = prior_value
  where receipt.workspace_id = target_workspace and receipt.operation_id = team_apply_seo_import.operation_id;
  return saved_revision;
end;
$$;

revoke all on function public.team_apply_seo_import(uuid, uuid, uuid, text, text, integer) from public, anon;
grant execute on function public.team_apply_seo_import(uuid, uuid, uuid, text, text, integer) to authenticated;
