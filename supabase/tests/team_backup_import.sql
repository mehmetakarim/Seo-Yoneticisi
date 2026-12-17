begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000031');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000031', 'Backup import test');
insert into public.workspace_members (workspace_id, user_id, role)
values ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'editor');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000031';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000031';
  backup jsonb := '{
    "contacts":[{"id":1,"name":"Person A","company":"","email":"person@example.invalid","phone":"","channel":"",
      "note":"","next_step_note":"","archived":0,"created_at":"2026-11-18T10:00:00","updated_at":"2026-11-18T10:00:00"}],
    "contact_events":[{"id":1,"contact_id":1,"at":"2026-11-18T10:00:00","kind":"note","note":"Fixture"}],
    "contact_tags":[{"contact_id":1,"tag":"Test"}],
    "contact_products":[{"contact_id":1,"sku":"SKU1","at":"2026-11-18T10:00:00"}],
    "quotes":[{"id":1,"no":"P-001","contact_id":1,"status":"sent","currency":"TRY","note":"","close_reason":"",
      "created_at":"2026-11-18T10:00:00","updated_at":"2026-11-18T10:00:00"}],
    "quote_items":[{"id":1,"quote_id":1,"name":"Line","qty":2,"unit_price":50,"tax_rate":20,"sort":0}],
    "quote_versions":[{"id":1,"quote_id":1,"version":1,
      "snapshot_json":"{\"currency\":\"TRY\",\"items\":[{\"name\":\"Line\",\"qty\":2}]}","at":"2026-11-18T10:00:00"}]
  }';
  result jsonb;
begin
  result := public.team_import_backup(ws, 'Office', backup);
  if (result->>'quotes')::int <> 1 or (result->>'quote_items')::int <> 1
    or (result->>'quote_versions')::int <> 1 then
    raise exception 'First backup was not imported';
  end if;
  if not (public.team_import_backup(ws, 'Office', backup)->>'already_imported')::boolean then
    raise exception 'Identical backup was not recognized';
  end if;
  backup := jsonb_set(backup, '{contacts,0,name}', '"Person B"');
  result := public.team_import_backup(ws, 'Laptop', backup);
  if (result->>'renamed_quotes')::int <> 1
    or (select count(*) from public.team_contacts where workspace_id = ws) <> 2
    or (select count(*) from public.team_quotes where workspace_id = ws) <> 2
    or (select count(*) from public.team_quote_versions where workspace_id = ws and snapshot_json #>> '{items,0,qty}' = '2') <> 2
    or not exists (select 1 from public.team_quotes q
      join public.team_contacts c on (c.workspace_id, c.id) = (q.workspace_id, q.contact_id)
      where q.workspace_id = ws and q.no like 'P-001 [%' and c.name = 'Person B') then
    raise exception 'Second backup lost records, versions or links';
  end if;
  begin
    perform public.team_import_backup(ws, 'Broken', jsonb_set(backup, '{quote_items,0,quote_id}', '99'));
    raise exception 'Broken foreign key was accepted';
  exception when foreign_key_violation then null;
  end;
  if (select count(*) from public.team_contacts where workspace_id = ws) <> 2 then
    raise exception 'Broken backup was partially inserted';
  end if;
end;
$$;
rollback;
