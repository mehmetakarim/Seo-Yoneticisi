begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000041');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000041', 'Offline contact test');
insert into public.workspace_members (workspace_id, user_id, role)
values ('10000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000041', 'editor');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000041';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000041';
  person uuid := '20000000-0000-0000-0000-000000000041';
  create_op uuid := '30000000-0000-0000-0000-000000000041';
  edit_op uuid := '30000000-0000-0000-0000-000000000042';
  stale_op uuid := '30000000-0000-0000-0000-000000000043';
  fields jsonb := '{"name":"Offline contact","company":"","email":"","phone":"","channel":"","note":"","next_step_at":null,"next_step_note":""}';
begin
  perform public.team_sync_contact(ws, create_op, person, null, fields);
  perform public.team_sync_contact(ws, create_op, person, null, fields);
  fields := jsonb_set(fields, '{name}', '"Second edit"');
  perform public.team_sync_contact(ws, edit_op, person, 1, fields);
  perform public.team_sync_contact(ws, edit_op, person, 1, fields);
  begin
    perform public.team_sync_contact(ws, stale_op, person, 1, jsonb_set(fields, '{name}', '"Stale name"'));
    raise exception 'Stale queued edit overwrote contact';
  exception when sqlstate 'PT409' then null;
  end;
  if (select count(*) from public.team_contacts where workspace_id = ws) <> 1
    or not exists (select 1 from public.team_contacts where workspace_id = ws and id = person
      and name = 'Second edit' and revision = 2) then
    raise exception 'Replay changed contact count or revision';
  end if;
end;
$$;
rollback;
