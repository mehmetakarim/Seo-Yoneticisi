begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000291'),
  ('00000000-0000-0000-0000-000000000292'),
  ('00000000-0000-0000-0000-000000000293');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000291', 'Contact event sync test'),
  ('10000000-0000-0000-0000-000000000292', 'Other workspace');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000291', '00000000-0000-0000-0000-000000000291', 'editor'),
  ('10000000-0000-0000-0000-000000000291', '00000000-0000-0000-0000-000000000292', 'owner'),
  ('10000000-0000-0000-0000-000000000291', '00000000-0000-0000-0000-000000000293', 'viewer');
insert into public.team_contacts (workspace_id, id, name) values
  ('10000000-0000-0000-0000-000000000291', '20000000-0000-0000-0000-000000000291', 'Contact event sync test'),
  ('10000000-0000-0000-0000-000000000292', '20000000-0000-0000-0000-000000000292', 'Other contact');

do $$
begin
  if has_function_privilege('anon', 'public.team_sync_contact_event(uuid,uuid,uuid,integer,timestamptz,jsonb)', 'execute')
    or has_function_privilege('service_role', 'public.team_sync_contact_event(uuid,uuid,uuid,integer,timestamptz,jsonb)', 'execute') then
    raise exception 'Only authenticated members should be able to invoke the RPC';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000291';

do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000291';
  other_ws uuid := '10000000-0000-0000-0000-000000000292';
  person uuid := '20000000-0000-0000-0000-000000000291';
  other_person uuid := '20000000-0000-0000-0000-000000000292';
  call_op uuid := '30000000-0000-0000-0000-000000000291';
  note_op uuid := '30000000-0000-0000-0000-000000000292';
  edit_op uuid := '30000000-0000-0000-0000-000000000293';
  call_at timestamptz := '2026-11-24 14:15:16.123+03';
  old_at timestamptz := '2026-11-23 09:00:00+00';
  call_fields jsonb := '{"kind":"call","note":"Call from an offline device","next_step_at":"2026-12-01","next_step_note":"Follow up"}';
  note_fields jsonb := '{"kind":"note","note":"Earlier note","next_step_at":null,"next_step_note":null}';
  edit_fields jsonb := '{"name":"Offline contact edited","company":"","email":"","phone":"","channel":"","note":"","next_step_at":null,"next_step_note":""}';
begin
  if public.team_sync_contact_event(ws, call_op, person, 1, call_at, call_fields) is distinct from call_op then
    raise exception 'First call should return the stable event identity';
  end if;
  set local timezone = 'Europe/Istanbul';
  if public.team_sync_contact_event(ws, call_op, person, 1, '2026-11-24 11:15:16.123+00', call_fields) is distinct from call_op then
    raise exception 'Retry in a different time zone should acknowledge the same event';
  end if;
  if not exists (select 1 from public.team_contacts where workspace_id = ws and id = person and revision = 2
      and last_contact_at = call_at and next_step_at = date '2026-12-01' and next_step_note = 'Follow up')
    or (select count(*) from public.team_contact_events where workspace_id = ws and contact_id = person) <> 1
    or not exists (select 1 from public.team_contact_events where workspace_id = ws and id = call_op
      and contact_id = person and at = call_at and kind = 'call' and note = 'Call from an offline device') then
    raise exception 'The first event or next step did not persist exactly once';
  end if;

  begin
    perform public.team_sync_contact_event(ws, call_op, person, 1, call_at, note_fields);
    raise exception 'Changed payload reused the committed operation';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_sync_contact_event(ws, note_op, person, 1, old_at, note_fields);
    raise exception 'Stale event overwrote the current revision';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_sync_contact_event(ws, note_op, other_person, 2, old_at, note_fields);
    raise exception 'A contact from another workspace was used';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_sync_contact_event(other_ws, note_op, other_person, 1, old_at, note_fields);
    raise exception 'A nonmember wrote another workspace';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000292', true);
  begin
    perform public.team_sync_contact_event(ws, call_op, person, 1, call_at, call_fields);
    raise exception 'Another authorized writer consumed the first actor’s receipt';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000293', true);
  begin
    perform public.team_sync_contact_event(ws, note_op, person, 2, old_at, note_fields);
    raise exception 'A viewer wrote a contact event';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000291', true);

  if public.team_sync_contact_event(ws, note_op, person, 2, old_at, note_fields) is distinct from note_op then
    raise exception 'A rolled-back request should not consume the operation identity';
  end if;
  if not exists (select 1 from public.team_contacts where workspace_id = ws and id = person and revision = 3
      and last_contact_at = call_at and next_step_at is null and next_step_note = '')
    or not exists (select 1 from public.team_contact_events where workspace_id = ws and id = note_op
      and contact_id = person and at = old_at and kind = 'note' and note = 'Earlier note') then
    raise exception 'An older event must keep its time and preserve the latest contact time';
  end if;

  begin
    perform public.team_sync_contact(ws, call_op, person, 3, edit_fields);
    raise exception 'A record edit reused an event receipt';
  exception when invalid_parameter_value then null;
  end;
  perform public.team_sync_contact(ws, edit_op, person, 3, edit_fields);
  begin
    perform public.team_sync_contact_event(ws, edit_op, person, 4, old_at, note_fields);
    raise exception 'An event reused a record edit receipt';
  exception when invalid_parameter_value then null;
  end;
  perform public.team_contact_action(ws, person, 4, 'tags', '{"tags":["Existing client"]}');
  if not exists (select 1 from public.team_contacts where workspace_id = ws and id = person
      and revision = 5 and name = 'Offline contact edited')
    or not exists (select 1 from public.team_contact_tags where workspace_id = ws and contact_id = person
      and tag = 'Existing client')
    or (select count(*) from public.team_contact_events where workspace_id = ws and contact_id = person) <> 2 then
    raise exception 'The previous contact RPCs must remain functional';
  end if;
end;
$$;

rollback;
