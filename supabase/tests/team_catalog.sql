begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000018');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000018', 'Catalog test'),
  ('10000000-0000-0000-0000-000000000019', 'Other catalog');
insert into public.workspace_members (workspace_id, user_id, role)
values ('10000000-0000-0000-0000-000000000018', '00000000-0000-0000-0000-000000000018', 'editor');

set local role service_role;
select public.team_replace_catalog('10000000-0000-0000-0000-000000000018', null,
  '[{"sku":"A","name":"First","facts":{"price1":50}},{"sku":"B","name":"Second","facts":{}}]');
select public.team_replace_catalog('10000000-0000-0000-0000-000000000019', null,
  '[{"sku":"A","name":"Other workspace","facts":{}}]');
reset role;
insert into public.team_product_seo (workspace_id, sku, draft)
values ('10000000-0000-0000-0000-000000000018', 'A', '{"target_keyword":"kept"}');

set local role service_role;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000018';
begin
  if public.team_replace_catalog(ws, 1, '[{"sku":"B","name":"Updated","facts":{}}]') <> 2 then
    raise exception 'Expected revision two';
  end if;
  begin
    perform public.team_replace_catalog(ws, 1, '[{"sku":"A","name":"Stale feed","facts":{}}]');
    raise exception 'Stale catalog was accepted';
  exception when serialization_failure then null;
  end;
  begin
    perform public.team_replace_catalog(ws, 2, '[]');
    raise exception 'Empty catalog was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_replace_catalog(ws, 2,
      '[{"sku":"A","name":"Duplicate one","facts":{}},{"sku":" A ","name":"Duplicate two","facts":{}}]');
    raise exception 'Duplicate catalog was accepted';
  exception when cardinality_violation then null;
  end;
  if (select revision from public.team_catalog_state where workspace_id = ws) <> 2 then
    raise exception 'Invalid feed advanced the revision';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000018';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000018';
begin
  if (select count(*) from public.team_catalog) <> 2
    or not exists (select 1 from public.team_catalog where sku = 'B' and active and name = 'Updated')
    or not exists (select 1 from public.team_catalog where sku = 'A' and not active)
    or not exists (select 1 from public.team_product_seo where sku = 'A' and draft->>'target_keyword' = 'kept') then
    raise exception 'Catalog access, deletion marker or SEO draft is wrong';
  end if;
  begin
    perform public.team_replace_catalog(ws, 2, '[{"sku":"B","name":"Client write","facts":{}}]');
    raise exception 'Desktop account wrote the feed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role service_role;
select public.team_replace_catalog('10000000-0000-0000-0000-000000000018', 2,
  '[{"sku":"A","name":"Returned","facts":{"price1":60}},{"sku":"B","name":"Updated","facts":{}}]');
set local role authenticated;
do $$
begin
  if not exists (select 1 from public.team_catalog where sku = 'A' and active and facts->>'price1' = '60')
    or not exists (select 1 from public.team_product_seo where sku = 'A' and draft->>'target_keyword' = 'kept') then
    raise exception 'Returning product did not retain its SEO draft';
  end if;
end;
$$;
rollback;
