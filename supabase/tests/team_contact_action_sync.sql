begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000301'),
  ('00000000-0000-0000-0000-000000000302'),
  ('00000000-0000-0000-0000-000000000303');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000301', 'Contact action sync test'),
  ('10000000-0000-0000-0000-000000000302', 'Other workspace');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000301', 'editor'),
  ('10000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000302', 'owner'),
  ('10000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000303', 'viewer');
insert into public.team_contacts (workspace_id, id, name) values
  ('10000000-0000-0000-0000-000000000301', '20000000-0000-0000-0000-000000000301', 'Contact action sync test'),
  ('10000000-0000-0000-0000-000000000302', '20000000-0000-0000-0000-000000000301', 'Isolated contact');
insert into public.team_contact_tags (workspace_id, contact_id, tag) values
  ('10000000-0000-0000-0000-000000000301', '20000000-0000-0000-0000-000000000301', 'Original tag');
insert into public.team_contact_products (workspace_id, contact_id, sku, at) values
  ('10000000-0000-0000-0000-000000000301', '20000000-0000-0000-0000-000000000301', 'OTHER-SKU', '2026-11-24T08:00:00Z'),
  ('10000000-0000-0000-0000-000000000302', '20000000-0000-0000-0000-000000000301', 'TEST-SKU', '2026-11-24T08:00:00Z');

do $$
declare
  rpc text := 'public.team_sync_contact_action(uuid,uuid,uuid,integer,timestamptz,text,jsonb)';
begin
  if has_function_privilege('anon', rpc, 'execute') or has_function_privilege('service_role', rpc, 'execute') then
    raise exception 'Only authenticated members should be able to invoke the RPC';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000301';

do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000301';
  other_ws uuid := '10000000-0000-0000-0000-000000000302';
  person uuid := '20000000-0000-0000-0000-000000000301';
  tags_op uuid := '30000000-0000-0000-0000-000000000301';
  link_op uuid := '30000000-0000-0000-0000-000000000302';
  relink_op uuid := '30000000-0000-0000-0000-000000000303';
  unlink_op uuid := '30000000-0000-0000-0000-000000000304';
  archive_op uuid := '30000000-0000-0000-0000-000000000305';
  restore_op uuid := '30000000-0000-0000-0000-000000000306';
  edit_op uuid := '30000000-0000-0000-0000-000000000307';
  operation_time timestamptz := '2026-11-24 14:15:16.123+03';
  tag_fields jsonb := '{"tags":[" Laptop ","Laptop","\tPrinter\t"," "]}';
  sku_fields jsonb := '{"sku":"  TEST-SKU  "}';
  edit_fields jsonb := '{"name":"Existing client edit","company":"","email":"","phone":"","channel":"","note":"","next_step_at":null,"next_step_note":""}';
  event_fields jsonb := '{"kind":"note","note":"Collision test","next_step_at":null,"next_step_note":null}';
  invalid record;
begin
  for invalid in select * from (values
    ('tags', '{"tags":["valid",3]}'::jsonb), ('tags', '{"tags":[null]}'::jsonb),
    ('tags', '{"tags":"Laptop"}'::jsonb), ('tags', '[]'::jsonb),
    ('link', '{"sku":"\t "}'::jsonb), ('unlink', '{"sku":"A","archived":false}'::jsonb),
    ('archive', '{"archived":"true"}'::jsonb), ('archive', '{}'::jsonb), ('other', '{}'::jsonb)
  ) as cases(action, fields) loop
    begin
      perform public.team_sync_contact_action(ws, tags_op, person, 1, operation_time, invalid.action, invalid.fields);
      raise exception 'Invalid contact action advanced the revision';
    exception when invalid_parameter_value then null;
    end;
  end loop;

  if public.team_sync_contact_action(ws, tags_op, person, 1, operation_time, 'tags', tag_fields) is distinct from tags_op then
    raise exception 'Saving tags did not acknowledge the operation identity';
  end if;
  set local timezone = 'Europe/Istanbul';
  if public.team_sync_contact_action(ws, tags_op, person, 1, '2026-11-24 11:15:16.123+00', 'tags', tag_fields) is distinct from tags_op
    or not exists (select 1 from public.team_contacts where workspace_id = ws and id = person and revision = 2)
    or (select array_agg(tag order by tag) from public.team_contact_tags where workspace_id = ws and contact_id = person)
      is distinct from array['Laptop','Printer'] then
    raise exception 'Tag replacement or lost-response retry was not applied exactly once';
  end if;
  begin
    perform public.team_sync_contact_action(ws, tags_op, person, 1, operation_time, 'tags', '{"tags":["Changed"]}');
    raise exception 'A different request consumed a committed receipt';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_sync_contact_action(ws, link_op, person, 1, operation_time, 'link', sku_fields);
    raise exception 'A stale link overwrote the current revision';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_sync_contact_action(other_ws, link_op, person, 1, operation_time, 'link', sku_fields);
    raise exception 'An editor accessed a different workspace';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000303', true);
  begin
    perform public.team_sync_contact_action(ws, link_op, person, 2, operation_time, 'link', sku_fields);
    raise exception 'A viewer linked a product';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000302', true);
  begin
    perform public.team_sync_contact_action(ws, tags_op, person, 1, operation_time, 'tags', tag_fields);
    raise exception 'Another authorized writer consumed the first actor’s receipt';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000301', true);

  perform public.team_sync_contact_action(ws, link_op, person, 2, operation_time, 'link', sku_fields);
  if public.team_sync_contact_action(ws, link_op, person, 2, operation_time, 'link', sku_fields) is distinct from link_op then
    raise exception 'The same product link identity was not acknowledged';
  end if;
  if not exists (select 1 from public.team_contacts where workspace_id = ws and id = person and revision = 3)
    or not exists (select 1 from public.team_contact_products where workspace_id = ws and contact_id = person
      and sku = 'TEST-SKU' and at = operation_time) then
    raise exception 'A synced product link lost its timestamp or changed revision twice';
  end if;
  perform public.team_sync_contact_action(ws, relink_op, person, 3, operation_time + interval '1 hour', 'link', sku_fields);
  if not exists (select 1 from public.team_contact_products where workspace_id = ws and contact_id = person
    and sku = 'TEST-SKU' and at = operation_time) then
    raise exception 'An already linked product lost its first link time';
  end if;
  perform public.team_sync_contact_action(ws, unlink_op, person, 4, operation_time, 'unlink', sku_fields);
  if exists (select 1 from public.team_contact_products where workspace_id = ws and contact_id = person and sku = 'TEST-SKU')
    or not exists (select 1 from public.team_contact_products where workspace_id = ws and contact_id = person and sku = 'OTHER-SKU') then
    raise exception 'Unlink did not remove only the requested product';
  end if;

  perform public.team_sync_contact_action(ws, archive_op, person, 5, operation_time, 'archive', '{"archived":true}');
  if not exists (select 1 from public.team_contacts where workspace_id = ws and id = person and revision = 6 and archived) then
    raise exception 'Soft archive did not change the contact state';
  end if;
  perform public.team_sync_contact_action(ws, restore_op, person, 6, operation_time, 'archive', '{"archived":false}');
  perform public.team_sync_contact_action(ws, archive_op, person, 5, operation_time, 'archive', '{"archived":true}');
  if not exists (select 1 from public.team_contacts where workspace_id = ws and id = person and revision = 7 and not archived) then
    raise exception 'Restoring failed or an older committed archive was reapplied';
  end if;

  begin
    perform public.team_sync_contact(ws, archive_op, person, 7, edit_fields);
    raise exception 'A record edit reused a contact action receipt';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_sync_contact_event(ws, archive_op, person, 7, operation_time, event_fields);
    raise exception 'A contact event reused a contact action receipt';
  exception when invalid_parameter_value then null;
  end;
  perform public.team_sync_contact(ws, edit_op, person, 7, edit_fields);
  perform public.team_contact_action(ws, person, 8, 'tags', '{"tags":["Existing client"]}');
  if not exists (select 1 from public.team_contacts where workspace_id = ws and id = person
    and revision = 9 and name = 'Existing client edit' and not archived)
    or not exists (select 1 from public.team_contact_tags where workspace_id = ws and contact_id = person and tag = 'Existing client') then
    raise exception 'The previous contact RPCs must remain functional';
  end if;
end;
$$;

reset role;
do $$
begin
  if not exists (select 1 from public.team_contact_products where workspace_id = '10000000-0000-0000-0000-000000000302'
    and contact_id = '20000000-0000-0000-0000-000000000301' and sku = 'TEST-SKU') then
    raise exception 'A similarly identified contact in another workspace was changed';
  end if;
end;
$$;

rollback;
