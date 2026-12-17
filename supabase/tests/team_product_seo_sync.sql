begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000028');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000028', 'Product SEO test');
insert into public.workspace_members values
  ('10000000-0000-0000-0000-000000000028', '00000000-0000-0000-0000-000000000028', 'editor');
insert into public.team_catalog (workspace_id, sku, name, facts)
values ('10000000-0000-0000-0000-000000000028', 'A', 'Test', '{}');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000028';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000028';
  operation uuid := '20000000-0000-0000-0000-000000000028';
  changes jsonb := '{"target_keyword":"test","tech_specs_json":[{"group":"Example","rows":[]}]}';
begin
  if public.team_sync_product_seo(ws, operation, 'A', null, changes) <> 1
    or public.team_sync_product_seo(ws, operation, 'A', null, changes) <> 1 then
    raise exception 'Revision one or replay failed';
  end if;
  begin
    perform public.team_sync_product_seo(ws, gen_random_uuid(), 'A', null, changes);
    raise exception 'Stale revision accepted';
  exception when sqlstate 'PT409' then null;
  end;
  if public.team_sync_product_seo(ws, gen_random_uuid(), 'A', 1, '{"meta_status":"done"}') <> 2 then
    raise exception 'Revision two failed';
  end if;
  if not exists (select 1 from public.team_product_seo where workspace_id = ws and sku = 'A'
    and revision = 2 and draft->>'target_keyword' = 'test' and draft->>'meta_status' = 'done') then
    raise exception 'Patch lost prior SEO fields';
  end if;

  changes := '{"tech_specs_json":[{"group":"New table","rows":[]}],"tech_model":"gemini-test",
    "tech_table_source_text":"Source used for generation","tech_history_json":[{
      "at":"2026-11-18 12:00","groups":[{"group":"Example","rows":[]}],"source":"Old source"
    }]}';
  operation := gen_random_uuid();
  if public.team_sync_product_seo(ws, operation, 'A', 2, changes) <> 3
    or public.team_sync_product_seo(ws, operation, 'A', 2, changes) <> 3 then
    raise exception 'Technical snapshot or replay failed';
  end if;
  if not exists (select 1 from public.team_product_seo where workspace_id = ws and sku = 'A'
    and revision = 3 and draft @> changes and draft->>'meta_status' = 'done') then
    raise exception 'Technical snapshot lost current or previous data';
  end if;
  begin
    perform public.team_sync_product_seo(ws, gen_random_uuid(), 'A', 2, changes);
    raise exception 'Stale technical snapshot accepted';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_sync_product_seo(ws, gen_random_uuid(), 'A', 3, '{"tech_history_json":[{"at":"now","groups":false}]}');
    raise exception 'Invalid technical history accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.team_sync_product_seo(gen_random_uuid(), gen_random_uuid(), 'A', 3, changes);
    raise exception 'Technical history accepted outside the workspace';
  exception when insufficient_privilege then null;
  end;

  changes := '{"draft_title":"New title","meta_model":"gemini-test","meta_history_json":[{
      "at":"2026-11-18 12:00","title":"Old title","descriptions":"Old description",
      "keywords":"old","search_keywords":"old search","target_keyword":"old target"
    }],"draft_details":"<p>New description</p>","details_model":"gemini-test","details_history_json":[{
      "at":"2026-11-18 12:00","html":"<p>Old description</p>","model":"gemini-prior"
    }]}';
  operation := gen_random_uuid();
  if public.team_sync_product_seo(ws, operation, 'A', 3, changes) <> 4
    or public.team_sync_product_seo(ws, operation, 'A', 3, changes) <> 4 then
    raise exception 'Generated drafts or replay failed';
  end if;
  if not exists (select 1 from public.team_product_seo where workspace_id = ws and sku = 'A'
    and revision = 4 and draft @> changes and draft->>'tech_table_source_text' = 'Source used for generation') then
    raise exception 'The new version lost earlier shared draft fields';
  end if;
  begin
    perform public.team_sync_product_seo(ws, gen_random_uuid(), 'A', 3, changes);
    raise exception 'Stale generation accepted';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_sync_product_seo(ws, gen_random_uuid(), 'A', 4, '{"meta_history_json":[{"at":"now","title":"x"}]}');
    raise exception 'Incomplete meta history accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.team_sync_product_seo(ws, gen_random_uuid(), 'A', 4,
      jsonb_build_object('details_history_json', (select jsonb_agg('{"at":"now","html":"<p>old</p>"}'::jsonb) from generate_series(1, 6))));
    raise exception 'More than five descriptions accepted';
  exception when sqlstate '22023' then null;
  end;
end;
$$;
rollback;
