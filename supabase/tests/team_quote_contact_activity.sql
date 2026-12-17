begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000311'),
  ('00000000-0000-0000-0000-000000000312');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000311', 'Quote contact activity test'),
  ('10000000-0000-0000-0000-000000000312', 'Other workspace');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000311', '00000000-0000-0000-0000-000000000311', 'editor'),
  ('10000000-0000-0000-0000-000000000311', '00000000-0000-0000-0000-000000000312', 'viewer');
insert into public.team_contacts (workspace_id, id, name, last_contact_at, next_step_at, next_step_note) values
  ('10000000-0000-0000-0000-000000000311', '20000000-0000-0000-0000-000000000311', 'Sales contact', now() - interval '1 day', current_date + 7, 'Existing follow-up'),
  ('10000000-0000-0000-0000-000000000311', '20000000-0000-0000-0000-000000000312', 'Rollback contact', null, null, ''),
  ('10000000-0000-0000-0000-000000000312', '20000000-0000-0000-0000-000000000311', 'Isolated contact', null, null, '');
insert into public.team_contact_products (workspace_id, contact_id, sku, at) values
  ('10000000-0000-0000-0000-000000000311', '20000000-0000-0000-0000-000000000311', 'EXISTING', '2026-11-01T00:00:00Z'),
  ('10000000-0000-0000-0000-000000000312', '20000000-0000-0000-0000-000000000311', 'ISOLATED', '2026-11-01T00:00:00Z');

-- A historic imported sent quote creates no new CRM event. A full version counter causes
-- an error after the status update, letting the test verify the entire transition rolls back.
insert into public.team_quotes (workspace_id, id, no, contact_id, status) values
  ('10000000-0000-0000-0000-000000000311', '30000000-0000-0000-0000-000000000311', 'HISTORIC-311', '20000000-0000-0000-0000-000000000311', 'sent'),
  ('10000000-0000-0000-0000-000000000311', '30000000-0000-0000-0000-000000000312', 'ROLLBACK-311', '20000000-0000-0000-0000-000000000312', 'draft');
insert into public.team_quote_items (workspace_id, quote_id, sku, name)
values ('10000000-0000-0000-0000-000000000311', '30000000-0000-0000-0000-000000000312', 'ROLLBACK-SKU', 'Rollback line');
insert into public.team_quote_versions (workspace_id, quote_id, version, snapshot_json, at)
values ('10000000-0000-0000-0000-000000000311', '30000000-0000-0000-0000-000000000312', 2147483647, '{}', now());

do $$
declare
  routine text := 'team_private.record_team_quote_sent_contact()';
begin
  if has_function_privilege('anon', routine, 'execute') or has_function_privilege('authenticated', routine, 'execute')
    or has_function_privilege('service_role', routine, 'execute') then
    raise exception 'CRM effects should only be invoked by the trigger';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000311';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000311';
  other_ws uuid := '10000000-0000-0000-0000-000000000312';
  person uuid := '20000000-0000-0000-0000-000000000311';
  rollback_person uuid := '20000000-0000-0000-0000-000000000312';
  rollback_quote uuid := '30000000-0000-0000-0000-000000000312';
  test_quote uuid;
  without_person uuid;
  sent_time timestamptz;
  lines jsonb := '[
    {"sku":"DUPLICATE","name":"Catalog line","qty":1,"unit_price":100,"tax_rate":20},
    {"sku":" DUPLICATE ","name":"Another line","qty":2,"unit_price":100,"tax_rate":20},
    {"sku":"EXISTING","name":"Previously linked product","qty":1,"unit_price":100,"tax_rate":20},
    {"name":"Manual service","qty":1,"unit_price":30,"tax_rate":20},
    {"sku":" ","name":"Empty SKU","qty":1,"unit_price":30,"tax_rate":20}
  ]';
begin
  test_quote := public.team_save_quote(ws, null, null, 'TEST-CRM-311', person, 'TRY', lines);
  if exists (select 1 from public.team_contact_events where workspace_id = ws) then
    raise exception 'Draft or historic quote should not record a send';
  end if;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000312', true);
  begin
    perform public.team_transition_quote(ws, test_quote, 1, 'sent', '');
    raise exception 'Viewer should not send a quote';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000311', true);
  begin
    perform public.team_transition_quote(other_ws, test_quote, 1, 'sent', '');
    raise exception 'A nonmember should not send a quote in another workspace';
  exception when insufficient_privilege then null;
  end;

  perform public.team_transition_quote(ws, test_quote, 1, 'sent', '');
  select q.sent_at into strict sent_time from public.team_quotes q where q.workspace_id = ws and q.id = test_quote;
  if sent_time is null
    or not exists (select 1 from public.team_quote_versions qv where qv.workspace_id = ws and qv.quote_id = test_quote and qv.version = 1)
    or not exists (select 1 from public.team_contact_events e where e.workspace_id = ws and e.contact_id = person
      and e.at = sent_time and e.kind = 'quote_sent' and e.note like '%TEST-CRM-311%')
    or not exists (select 1 from public.team_contacts c where c.workspace_id = ws and c.id = person and c.revision = 2
      and c.last_contact_at = sent_time and c.next_step_at = current_date + 7 and c.next_step_note = 'Existing follow-up')
    or (select count(*) from public.team_contact_products p where p.workspace_id = ws and p.contact_id = person) <> 2
    or not exists (select 1 from public.team_contact_products p where p.workspace_id = ws and p.contact_id = person and p.sku = 'DUPLICATE' and p.at = sent_time)
    or not exists (select 1 from public.team_contact_products p where p.workspace_id = ws and p.contact_id = person and p.sku = 'EXISTING' and p.at = '2026-11-01T00:00:00Z') then
    raise exception 'The sent quote, contact activity or product links were not recorded correctly';
  end if;

  begin
    perform public.team_transition_quote(ws, test_quote, 1, 'sent', '');
    raise exception 'A stale retry should fail';
  exception when serialization_failure then null;
  end;
  begin
    perform public.team_transition_quote(ws, test_quote, 2, 'sent', '');
    raise exception 'An already sent quote should not create another send';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.team_contact_events e where e.workspace_id = ws and e.contact_id = person) <> 1 then
    raise exception 'Retry duplicated the CRM event';
  end if;

  perform public.team_transition_quote(ws, test_quote, 2, 'draft', '');
  perform public.team_save_quote(ws, test_quote, 3, 'TEST-CRM-311', person, 'TRY',
    '[{"sku":"REVISED-SKU","name":"Revised product","qty":1,"unit_price":100,"tax_rate":20}]');
  perform public.team_transition_quote(ws, test_quote, 4, 'sent', '');
  without_person := public.team_save_quote(ws, null, null, 'WALK-IN-311', null, 'TRY', lines);
  perform public.team_transition_quote(ws, without_person, 1, 'sent', '');
  if (select count(*) from public.team_contact_events e where e.workspace_id = ws) <> 2
    or (select count(*) from public.team_contact_products p where p.workspace_id = ws) <> 3
    or not exists (select 1 from public.team_contact_products p where p.workspace_id = ws and p.contact_id = person and p.sku = 'REVISED-SKU')
    or not exists (select 1 from public.team_contacts c where c.workspace_id = ws and c.id = person and c.revision = 3)
    or not exists (select 1 from public.team_quote_versions qv where qv.workspace_id = ws and qv.quote_id = test_quote and qv.version = 2) then
    raise exception 'Only a genuine new send should create another CRM event';
  end if;

  begin
    perform public.team_transition_quote(ws, rollback_quote, 1, 'sent', '');
    raise exception 'Sending should fail if the version cannot be written';
  exception when numeric_value_out_of_range then null;
  end;
  if not exists (select 1 from public.team_quotes q where q.workspace_id = ws and q.id = rollback_quote and q.status = 'draft' and q.revision = 1)
    or not exists (select 1 from public.team_contacts c where c.workspace_id = ws and c.id = rollback_person and c.revision = 1 and c.last_contact_at is null)
    or exists (select 1 from public.team_contact_events e where e.workspace_id = ws and e.contact_id = rollback_person)
    or exists (select 1 from public.team_contact_products p where p.workspace_id = ws and p.contact_id = rollback_person) then
    raise exception 'Quote and CRM changes should roll back together';
  end if;
end;
$$;

reset role;
do $$
begin
  if not exists (select 1 from public.team_contacts where workspace_id = '10000000-0000-0000-0000-000000000312'
      and id = '20000000-0000-0000-0000-000000000311' and revision = 1 and last_contact_at is null)
    or exists (select 1 from public.team_contact_events where workspace_id = '10000000-0000-0000-0000-000000000312')
    or not exists (select 1 from public.team_contact_products where workspace_id = '10000000-0000-0000-0000-000000000312' and sku = 'ISOLATED') then
    raise exception 'A similarly identified contact in another workspace was changed';
  end if;
end;
$$;

rollback;
