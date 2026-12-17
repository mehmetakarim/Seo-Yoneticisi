begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000b2');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-0000000000b1', 'Today decisions fixture'),
  ('10000000-0000-0000-0000-0000000000b2', 'Other Today fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'editor'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2', 'viewer');
insert into public.team_catalog (workspace_id, sku, name, facts, active) values
  ('10000000-0000-0000-0000-0000000000b1', 'SKU-1', 'Product', '{"url":"https://merchant.example.com/urun/product"}', true),
  ('10000000-0000-0000-0000-0000000000b1', 'SKU-2', 'Review product', '{"url":"https://merchant.example.com/urun/review"}', true),
  ('10000000-0000-0000-0000-0000000000b1', 'INACTIVE', 'Inactive product', '{}', false),
  ('10000000-0000-0000-0000-0000000000b2', 'SKU-1', 'Other product', '{"url":"https://other.example.com/urun/product"}', true);
insert into public.team_contacts (workspace_id, id, name, next_step_at, next_step_note, last_contact_at)
values ('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-0000000000b1', 'Contact', current_date-2, 'Return call', now()-interval '1 day');
insert into public.team_today_decisions (workspace_id, kind, reference, revision, action, occurred_at, actor)
values ('10000000-0000-0000-0000-0000000000b2','product','SKU-1',1,'dismiss',now() at time zone 'UTC','00000000-0000-0000-0000-0000000000b1');

do $$
declare
  rpc text := 'public.team_sync_today_decision(uuid,uuid,text,text,bigint,text,date,text,timestamptz,boolean,bigint)';
begin
  if has_function_privilege('anon', rpc, 'execute')
    or has_table_privilege('authenticated', 'public.team_today_decisions', 'insert,update,delete')
    or has_table_privilege('authenticated', 'team_private.today_decision_receipts', 'select') then
    raise exception 'Today receipts or decisions can bypass the RPC';
  end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000b1';
  other_ws uuid := '10000000-0000-0000-0000-0000000000b2';
  contact text := '20000000-0000-0000-0000-0000000000b1';
  done_op uuid := '30000000-0000-0000-0000-0000000000b1';
  restore_op uuid := '30000000-0000-0000-0000-0000000000b2';
  snooze_op uuid := '30000000-0000-0000-0000-0000000000b3';
  stale_op uuid := '30000000-0000-0000-0000-0000000000b4';
  contact_op uuid := '30000000-0000-0000-0000-0000000000b5';
  review_op uuid := '30000000-0000-0000-0000-0000000000b7';
  acted timestamptz := now() - interval '2 days';
  marker text := '2026-11-20T14:00:00';
  recorded jsonb;
begin
  if exists (select 1 from public.team_today_decisions where workspace_id=other_ws) then
    raise exception 'Unrelated workspace decision was visible';
  end if;
  begin
    perform public.team_sync_today_decision(other_ws, done_op, 'product', 'SKU-1', 1, 'done', null, marker, acted, true);
    raise exception 'Unrelated workspace decision could be written';
  exception when insufficient_privilege then null;
  end;

  recorded := public.team_sync_today_decision(ws, done_op, 'product', 'SKU-1', null, 'done', null, marker, acted, true);
  if recorded->'revision' is distinct from '1'::jsonb or recorded->>'action' is distinct from 'done'
    or recorded->>'analyzed_at' is distinct from marker
    or (recorded->>'occurred_at')::timestamp is distinct from acted at time zone 'UTC' then
    raise exception 'Wrong product decision receipt';
  end if;
  begin
    perform public.team_sync_today_decision(ws, done_op, 'product', 'SKU-1', null, 'done', null, marker, acted, false);
    raise exception 'Different payload reused a valid operation identifier';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_sync_today_decision(ws, stale_op, 'product', 'SKU-1', null, 'dismiss', null, null, acted, false);
    raise exception 'Blind creation overwrote decision';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_sync_today_decision(ws, stale_op, 'product', 'INACTIVE', null, 'done', null, marker, acted, false);
    raise exception 'Inactive product was completed';
  exception when sqlstate 'PT409' then null;
  end;
  if public.team_sync_today_decision(ws, restore_op, 'product', 'SKU-1', 1, 'restore', null, null, acted + interval '1 minute', false)->'revision'
    is distinct from '2'::jsonb then raise exception 'Restore did not create a tombstone'; end if;
  if public.team_sync_today_decision(ws, done_op, 'product', 'SKU-1', null, 'done', null, marker, acted, true)
    is distinct from recorded then raise exception 'Replay did not return the original server result'; end if;
  begin
    perform public.team_sync_today_decision(ws, stale_op, 'product', 'SKU-1', 1, 'dismiss', null, null, acted, false);
    raise exception 'Stale decision overwrote tombstone';
  exception when sqlstate 'PT409' then null;
  end;

  if public.team_sync_today_decision(ws, review_op, 'product', 'SKU-2', null, 'done', null, marker, acted, false)->>'action'
    is distinct from 'done' then raise exception 'Product review was not marked done'; end if;
  if public.team_sync_today_decision(ws, snooze_op, 'query', 'search term', null, 'snooze', current_date+1, null, now(), false)->>'until_day'
    is distinct from (current_date+1)::text then raise exception 'Snooze expiry did not persist'; end if;
  begin
    perform public.team_sync_today_decision(ws, contact_op, 'contact', contact, null, 'done', null, marker, acted, true, 1);
    raise exception 'Contact activity could assert a store change';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_sync_today_decision(ws, contact_op, 'contact', contact, null, 'done', null, marker, acted, false, 2);
    raise exception 'Stale contact revision still changed follow-up';
  exception when sqlstate 'PT409' then null;
  end;
  if exists (select 1 from public.team_today_decisions where workspace_id=ws and reference in (contact, 'INACTIVE')) then
    raise exception 'A failed side effect left a decision behind';
  end if;
  perform public.team_sync_today_decision(ws, contact_op, 'contact', contact, null, 'done', null, marker, acted, false, 1);
  perform public.team_sync_today_decision(ws, contact_op, 'contact', contact, null, 'done', null, marker, acted, false, 1);
  if (select count(*) from public.team_seo_work_events where workspace_id=ws) <> 1
    or not exists (select 1 from public.team_seo_work_events where workspace_id=ws and sku='SKU-1'
      and url='https://merchant.example.com/urun/product' and kind='manual_done' and reaches_store
      and occurred_at=acted at time zone 'UTC') then raise exception 'Product measurement was duplicated or wrong'; end if;
  if (select count(*) from public.team_contact_events where workspace_id=ws and contact_id=contact::uuid) <> 1
    or not exists (select 1 from public.team_contact_events where workspace_id=ws and contact_id=contact::uuid
      and at=acted and kind='followup_done')
    or not exists (select 1 from public.team_contacts where workspace_id=ws and id=contact::uuid and revision=2
      and next_step_at is null and next_step_note='' and last_contact_at=now()-interval '1 day') then
    raise exception 'Contact follow-up effect was duplicated, incomplete or regressed last contact time';
  end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000b1';
begin
  if (select count(*) from public.team_today_decisions where workspace_id=ws) <> 4 then
    raise exception 'Viewer cannot read shared decisions';
  end if;
  begin
    perform public.team_sync_today_decision(ws, '30000000-0000-0000-0000-0000000000b6', 'query', 'search term', 1, 'dismiss', null, null, now(), false);
    raise exception 'Viewer could write a decision';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
