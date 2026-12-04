begin;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000094'),
  ('00000000-0000-0000-0000-000000000095');
insert into public.workspaces (id, name)
values ('10000000-0000-0000-0000-000000000094', 'Feed review test');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000094', '00000000-0000-0000-0000-000000000094', 'editor'),
  ('10000000-0000-0000-0000-000000000094', '00000000-0000-0000-0000-000000000095', 'viewer');
insert into public.team_catalog (workspace_id, sku, name, facts)
values ('10000000-0000-0000-0000-000000000094', 'FEED-REVIEW', 'Sample', '{}');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000094';
do $$
declare
  workspace uuid := '10000000-0000-0000-0000-000000000094';
  operation uuid := gen_random_uuid();
  review jsonb := '{"reviewed_fp":"0123456789abcdef","reviewed_facts_json":{
    "name":"Sample","brand":"","main_category":"","category":"","details":"<p>Sample</p>",
    "images":["https://example.test/sample.jpg"]
  }}';
  invalid jsonb;
begin
  perform public.team_sync_product_seo(workspace, gen_random_uuid(), 'FEED-REVIEW', null,
    '{"meta_status":"done","draft_title":"Existing title"}');
  if public.team_sync_product_seo(workspace, operation, 'FEED-REVIEW', 1, review) <> 2
    or public.team_sync_product_seo(workspace, operation, 'FEED-REVIEW', 1, review) <> 2 then
    raise exception 'Review revision or replay failed';
  end if;
  if not exists (
    select 1 from public.team_product_seo
    where workspace_id = workspace and sku = 'FEED-REVIEW' and revision = 2
      and draft @> review and draft @> '{"meta_status":"done","draft_title":"Existing title"}'
  ) then
    raise exception 'The review was lost or changed an existing SEO field';
  end if;

  foreach invalid in array array[
    review - 'reviewed_fp',
    review - 'reviewed_facts_json',
    jsonb_set(review, '{reviewed_fp}', '"wrong"'),
    jsonb_set(review, '{reviewed_facts_json,images}', '[1]'),
    jsonb_set(review, '{reviewed_facts_json,category}', 'null'),
    jsonb_set(review, '{reviewed_facts_json}', '[]')
  ] loop
    begin
      perform public.team_sync_product_seo(workspace, gen_random_uuid(), 'FEED-REVIEW', 2, invalid);
      raise exception 'Invalid feed review accepted';
    exception when sqlstate '22023' then null;
    end;
  end loop;
  begin
    perform public.team_sync_product_seo(workspace, gen_random_uuid(), 'FEED-REVIEW', 1, review);
    raise exception 'Stale feed review accepted';
  exception when sqlstate 'PT409' then null;
  end;
  if public.team_sync_product_seo(workspace, gen_random_uuid(), 'FEED-REVIEW', 2, '{"target_keyword":"sample"}') <> 3 then
    raise exception 'An existing client could not save the next revision';
  end if;
  if not exists (select 1 from public.team_product_seo where workspace_id = workspace and sku = 'FEED-REVIEW'
      and draft @> review and draft ->> 'target_keyword' = 'sample') then
    raise exception 'An existing client update lost the shared feed review';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000095';
do $$
begin
  perform public.team_sync_product_seo('10000000-0000-0000-0000-000000000094', gen_random_uuid(), 'FEED-REVIEW', 3,
    '{"reviewed_fp":"0123456789abcdef","reviewed_facts_json":{"name":"Sample","brand":"","main_category":"","category":"","details":"","images":[]}}');
  raise exception 'Viewer recorded a feed review';
exception when insufficient_privilege then null;
end;
$$;
rollback;
