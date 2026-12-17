begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000021');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000021', 'Contact workflow test');
insert into public.workspace_members (workspace_id, user_id, role)
values ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'editor');
insert into public.team_contacts (workspace_id, id, name)
values ('10000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000021', 'Contact workflow test');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000021';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000021';
  person uuid := '20000000-0000-0000-0000-000000000021';
begin
  perform public.team_contact_action(ws, person, 1, 'event',
    '{"kind":"call","note":"Test call","next_step_at":"2026-12-01","next_step_note":"Follow up"}');
  begin
    perform public.team_contact_action(ws, person, 1, 'tags', '{"tags":["stale"]}');
    raise exception 'Stale contact action succeeded';
  exception when serialization_failure then null;
  end;
  perform public.team_contact_action(ws, person, 2, 'tags', '{"tags":["tag"," tag ",""]}');
  perform public.team_contact_action(ws, person, 3, 'link', '{"sku":"SKU-TEST"}');
  if (select count(*) from public.team_contact_products where contact_id = person) <> 1 then
    raise exception 'Product link was not written';
  end if;
  perform public.team_contact_action(ws, person, 4, 'unlink', '{"sku":"SKU-TEST"}');
  if not exists (select 1 from public.team_contacts where id = person and revision = 5
      and last_contact_at is not null and next_step_at = date '2026-12-01')
    or (select count(*) from public.team_contact_events where contact_id = person) <> 1
    or (select count(*) from public.team_contact_tags where contact_id = person and tag = 'tag') <> 1
    or exists (select 1 from public.team_contact_products where contact_id = person) then
    raise exception 'Contact event, revision, tags or product link state was incorrect';
  end if;
end;
$$;
rollback;
