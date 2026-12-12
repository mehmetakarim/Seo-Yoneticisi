begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000011'),
  ('00000000-0000-0000-0000-000000000012'),
  ('00000000-0000-0000-0000-000000000013'),
  ('00000000-0000-0000-0000-000000000014');
insert into public.workspaces (id,name) values
  ('10000000-0000-0000-0000-000000000011','Sales'),
  ('10000000-0000-0000-0000-000000000012','General');
insert into public.workspace_members (workspace_id,user_id,role) values
  ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000011','owner'),
  ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012','editor'),
  ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000013','viewer'),
  ('10000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000014','editor');

insert into public.team_contacts (workspace_id,id,name,kobidestek_legacy)
values ('10000000-0000-0000-0000-000000000011','20000000-0000-0000-0000-000000000011','Test customer',
        '{"id":"42","created_at":null,"is_active":true}');
insert into public.team_quotes (workspace_id,id,no,contact_id,status,kobidestek_legacy)
values ('10000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011','KOBI-0001',
        '20000000-0000-0000-0000-000000000011','draft',
        '{"id":"22","original_no":"KOBI-0001","items":[{"id":"4","profitability":"7.20"}]}');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000012';
do $$
declare
  w constant uuid := '10000000-0000-0000-0000-000000000011';
  c constant uuid := '20000000-0000-0000-0000-000000000011';
  q constant uuid := '30000000-0000-0000-0000-000000000011';
  contact_fields constant jsonb := '{"name":"Test customer","company":"","email":"","phone":"","channel":"","note":"","next_step_note":""}';
  quote_fields constant jsonb := jsonb_build_object('no', 'KOBI-0001', 'currency', 'USD', 'contact_id', c);
  lines constant jsonb := '[{"id":"40000000-0000-0000-0000-000000000011","name":"Fixture","qty":2,"unit_price":30,"tax_rate":0,"cost":null}]';
begin
  begin
    insert into public.team_contacts (workspace_id, name, kobidestek_legacy) values (w, 'forged', '{"id":"1"}');
    raise exception 'Direct insert forged a source snapshot';
  exception when insufficient_privilege then null; end;
  perform public.team_sync_contact(w, '50000000-0000-0000-0000-000000000011', c, 1,
    contact_fields || '{"sales_profile":{"address":"Example","country_code":"TR","customer_types":["corporate"]}}');
  perform public.team_sync_quote(w, '60000000-0000-0000-0000-000000000011', q, 1,
    quote_fields || '{"sales_context":{"source":"Telefon","segment":"Donanım"}}', lines);
  -- An older client omits the new fields when editing the same records.
  perform public.team_sync_contact(w, '50000000-0000-0000-0000-000000000012', c, 2, contact_fields);
  perform public.team_sync_quote(w, '60000000-0000-0000-0000-000000000012', q, 2, quote_fields, lines);
  if not exists (select 1 from public.team_contacts where id=c
    and sales_profile->>'country_code' = 'TR' and kobidestek_legacy->>'id' = '42') then
    raise exception 'Customer profile or historical fields were lost';
  end if;
  if not exists (select 1 from public.team_quotes where id=q and sales_context->>'source' = 'Telefon'
    and kobidestek_legacy #>> '{items,0,profitability}' = '7.20' and sent_at is null and closed_at is null) then
    raise exception 'Quote context, dates or historical lines were altered';
  end if;
  if not exists (select 1 from public.team_quote_items where quote_id=q and qty*unit_price=60 and cost is null) then
    raise exception 'Quote total or unknown cost changed';
  end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000013';
do $$
begin
  if (select count(*) from public.team_contacts) <> 1 or (select count(*) from public.team_quote_items) <> 1 then
    raise exception 'Sales viewer cannot read allowed records';
  end if;
  begin
    perform public.team_sync_quote('10000000-0000-0000-0000-000000000011',
      gen_random_uuid(),'30000000-0000-0000-0000-000000000011',3,'{}','[]');
    raise exception 'Viewer write RPC was allowed';
  exception when insufficient_privilege then null; end;
end $$;

-- A dashboard-only legacy user stays outside the dedicated sales workspace.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000014';
do $$
begin
  if exists(select 1 from public.team_contacts) or exists(select 1 from public.team_quotes)
    or exists(select 1 from public.team_quote_items) then
    raise exception 'Member of another workspace can read sales records';
  end if;
  begin
    perform public.team_sync_contact('10000000-0000-0000-0000-000000000011',
      gen_random_uuid(),'20000000-0000-0000-0000-000000000011',3,'{}');
    raise exception 'Cross-workspace contact write RPC was allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.team_quote_trash('10000000-0000-0000-0000-000000000011');
    raise exception 'Cross-workspace trash read RPC was allowed';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
do $$
begin
  perform public.team_transition_quote('10000000-0000-0000-0000-000000000011',
    '30000000-0000-0000-0000-000000000011',3,'sent','');
  if not exists (select 1 from public.team_quote_versions
    where quote_id='30000000-0000-0000-0000-000000000011'
    and snapshot_json #>> '{quote,sales_context,segment}' = 'Donanım') then
    raise exception 'Sales context missing from sent version';
  end if;
end $$;

rollback;
