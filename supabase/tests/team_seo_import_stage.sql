begin;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000021'), ('00000000-0000-0000-0000-000000000022');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000021', 'SEO import test');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'editor'),
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000022', 'viewer');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000021';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000021';
  op uuid := '20000000-0000-0000-0000-000000000021';
  local_rows jsonb := '[{"sku":"A","draft":{"draft_title":"First"}}]';
  backup_rows jsonb := '[{"sku":"A","draft":{"draft_title":"Other","meta_history_json":[{"title":"Earlier"}]}}]';
begin
  perform public.team_stage_seo_import(ws, op, local_rows, backup_rows);
  perform public.team_stage_seo_import(ws, op, local_rows, backup_rows);
  begin
    perform public.team_stage_seo_import(ws, op, local_rows, '[]');
    raise exception 'Modified replay accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_stage_seo_import(ws, gen_random_uuid(), local_rows || local_rows, backup_rows);
    raise exception 'Duplicate SKU accepted';
  exception when unique_violation then null;
  end;
  if (select count(*) from public.team_seo_imports) <> 1
    or (select count(*) from public.team_seo_import_rows) <> 2
    or not exists (select 1 from public.team_seo_import_rows where source = 'local' and draft->>'draft_title' = 'First')
    or not exists (select 1 from public.team_seo_import_rows where source = 'backup'
      and draft #>> '{meta_history_json,0,title}' = 'Earlier')
    or exists (select 1 from public.team_product_seo where workspace_id = ws) then
    raise exception 'SEO staging did not preserve source data';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
do $$
begin
  if exists (select 1 from public.team_seo_import_rows) then
    raise exception 'Viewer read staging data';
  end if;
  begin
    perform public.team_stage_seo_import('10000000-0000-0000-0000-000000000021', gen_random_uuid(), '[]', '[]');
    raise exception 'Viewer staged SEO data';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
