begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000024');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000024', 'SEO apply test');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000024', '00000000-0000-0000-0000-000000000024', 'editor');
insert into public.team_catalog (workspace_id, sku, name, facts)
values ('10000000-0000-0000-0000-000000000024', 'A', 'Product A', '{}');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000024';
do $$
declare
  workspace uuid := '10000000-0000-0000-0000-000000000024';
  batch uuid := '20000000-0000-0000-0000-000000000024';
  first_op uuid := '30000000-0000-0000-0000-000000000024';
  edit_op uuid := '30000000-0000-0000-0000-000000000025';
begin
  perform public.team_stage_seo_import(workspace, batch,
    '[{"sku":"A","draft":{"draft_title":"Original"}},{"sku":"B","draft":{"draft_title":"Unmatched"}}]',
    '[{"sku":"A","draft":{"draft_title":"Other"}}]');
  if public.team_apply_seo_import(workspace, first_op, batch, 'A', 'local', null) <> 1
    or public.team_apply_seo_import(workspace, first_op, batch, 'A', 'local', null) <> 1 then
    raise exception 'First apply or replay did not return revision 1';
  end if;
  begin
    perform public.team_apply_seo_import(workspace, edit_op, batch, 'A', 'backup', null);
    raise exception 'Stale selection was accepted';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_apply_seo_import(workspace, gen_random_uuid(), batch, 'B', 'local', null);
    raise exception 'Unmatched product was applied';
  exception when invalid_parameter_value then null;
  end;
  if public.team_apply_seo_import(workspace, edit_op, batch, 'A', 'backup', 1) <> 2 then
    raise exception 'Second apply did not advance revision';
  end if;
  if not exists (select 1 from public.team_product_seo where workspace_id = workspace
    and sku = 'A' and revision = 2 and draft->>'draft_title' = 'Other')
    or (select count(*) from public.team_seo_import_rows where workspace_id = workspace) <> 3 then
    raise exception 'Staged rows or canonical draft were lost';
  end if;
end;
$$;
reset role;
do $$
begin
  if not exists (select 1 from team_private.seo_apply_receipts where
    operation_id = '30000000-0000-0000-0000-000000000025' and previous_draft->>'draft_title' = 'Original') then
    raise exception 'Previous canonical SEO draft was not retained';
  end if;
end;
$$;
rollback;
