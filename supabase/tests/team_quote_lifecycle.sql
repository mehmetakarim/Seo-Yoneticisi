begin;

insert into auth.users (id) values
  ('60000000-0000-0000-0000-000000000026'),
  ('60000000-0000-0000-0000-000000000027'),
  ('60000000-0000-0000-0000-000000000028');
insert into public.workspaces (id, name) values
  ('61000000-0000-0000-0000-000000000026', 'Quote lifecycle'),
  ('61000000-0000-0000-0000-000000000027', 'Separate workspace');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('61000000-0000-0000-0000-000000000026', '60000000-0000-0000-0000-000000000026', 'editor'),
  ('61000000-0000-0000-0000-000000000026', '60000000-0000-0000-0000-000000000027', 'viewer'),
  ('61000000-0000-0000-0000-000000000027', '60000000-0000-0000-0000-000000000028', 'owner');

do $$
begin
  if has_function_privilege('anon', 'public.team_quote_lifecycle(uuid,uuid,integer,text)', 'execute')
    or has_function_privilege('anon', 'public.team_quote_trash(uuid)', 'execute')
    or has_table_privilege('anon', 'public.team_quote_trash_state', 'select')
    or not exists (select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_quote_trash_state') then
    raise exception 'Trash privileges or Realtime registration are incorrect';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '60000000-0000-0000-0000-000000000026';
do $$
declare
  ws uuid := '61000000-0000-0000-0000-000000000026';
  editor uuid := '60000000-0000-0000-0000-000000000026';
  viewer uuid := '60000000-0000-0000-0000-000000000027';
  outsider uuid := '60000000-0000-0000-0000-000000000028';
  target_id uuid;
  fields jsonb := '{"no":"LIFECYCLE-26","currency":"TRY","note":"Revision"}';
  old_lines jsonb := '[{"name":"Initial","qty":2,"unit_price":100,"tax_rate":20}]';
  new_lines jsonb := '[{"id":"62000000-0000-0000-0000-000000000026","name":"Revised","qty":3,"unit_price":120,"tax_rate":20}]';
  original jsonb;
  saved integer;
begin
  target_id := public.team_save_quote(ws, null, null, 'LIFECYCLE-26', null, 'TRY', old_lines);
  perform public.team_transition_quote(ws, target_id, 1, 'sent', '');
  select v.snapshot_json into strict original from public.team_quote_versions v where v.workspace_id = ws and v.quote_id = target_id and v.version = 1;

  begin
    perform public.team_quote_lifecycle(ws, target_id, 1, 'revise');
    raise exception 'A stale revision reopened the quote';
  exception when sqlstate 'PT409' then null;
  end;
  saved := public.team_quote_lifecycle(ws, target_id, 2, 'revise');
  if saved <> 3 then raise exception 'Sent quote revision did not return a new draft version'; end if;
  saved := public.team_sync_quote(ws, '63000000-0000-0000-0000-000000000026', target_id, 3, fields, new_lines);
  if saved <> 4 then raise exception 'Existing synchronized draft save no longer works'; end if;
  perform public.team_transition_quote(ws, target_id, 4, 'sent', '');
  perform public.team_transition_quote(ws, target_id, 5, 'won', 'Confirmed');
  saved := public.team_quote_lifecycle(ws, target_id, 6, 'revise');
  if saved <> 7 then raise exception 'Won quote could not be revised'; end if;
  perform public.team_transition_quote(ws, target_id, 7, 'sent', '');
  perform public.team_transition_quote(ws, target_id, 8, 'expired', 'Past valid date');
  saved := public.team_quote_lifecycle(ws, target_id, 9, 'revise');
  if saved <> 10 then raise exception 'Expired quote could not be revised'; end if;
  perform public.team_transition_quote(ws, target_id, 10, 'sent', '');
  perform public.team_transition_quote(ws, target_id, 11, 'lost', 'Price');
  saved := public.team_quote_lifecycle(ws, target_id, 12, 'revise');
  if saved <> 13 or not exists (select 1 from public.team_quotes q where q.workspace_id = ws and q.id = target_id
      and q.status = 'draft' and q.close_reason = '' and q.closed_at is null) then
    raise exception 'Lost quote could not be revised into an editable draft';
  end if;

  saved := public.team_quote_lifecycle(ws, target_id, 13, 'trash');
  if saved <> 14 or exists (select 1 from public.team_quotes q where q.workspace_id = ws and q.id = target_id)
    or exists (select 1 from public.team_quote_items i where i.workspace_id = ws and i.quote_id = target_id)
    or exists (select 1 from public.team_quote_versions v where v.workspace_id = ws and v.quote_id = target_id)
    or not exists (select 1 from public.team_quote_trash(ws) q where q.id = target_id and q.revision = 14)
    or not exists (select 1 from public.team_quote_trash_state m where m.workspace_id = ws and m.quote_id = target_id
      and m.trashed and m.revision = 14) then
    raise exception 'Archived quote, children, or Realtime marker have incorrect visibility';
  end if;

  begin
    perform public.team_save_quote(ws, target_id, 14, 'Hidden', null, 'USD', old_lines);
    raise exception 'Existing save RPC changed archived quote';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_sync_quote(ws, '63000000-0000-0000-0000-000000000027', target_id, 14, fields, new_lines);
    raise exception 'Existing sync RPC changed archived quote';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_transition_quote(ws, target_id, 14, 'sent', '');
    raise exception 'Existing transition RPC changed archived quote';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    insert into public.team_quotes (workspace_id, no, deleted_at) values (ws, 'Hidden insert', now());
    raise exception 'Direct insert bypassed lifecycle';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.team_quote_trash_state m set trashed = false where m.workspace_id = ws and m.quote_id = target_id;
    raise exception 'Authenticated client can forge a trash marker';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', viewer::text, true);
  if not exists (select 1 from public.team_quote_trash_state m where m.workspace_id = ws and m.quote_id = target_id and m.trashed) then
    raise exception 'Workspace viewer cannot learn when to refresh quote visibility';
  end if;
  begin
    perform public.team_quote_trash(ws);
    raise exception 'Viewer read restricted trash metadata';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_quote_lifecycle(ws, target_id, 14, 'restore');
    raise exception 'Viewer restored quote';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  if exists (select 1 from public.team_quote_trash_state m where m.workspace_id = ws and m.quote_id = target_id) then
    raise exception 'An outsider read the Realtime marker';
  end if;
  begin
    perform public.team_quote_trash(ws);
    raise exception 'Outsider read trash metadata';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', editor::text, true);
  saved := public.team_quote_lifecycle(ws, target_id, 14, 'restore');
  if saved <> 15 or exists (select 1 from public.team_quote_trash(ws) q where q.id = target_id)
    or not exists (select 1 from public.team_quotes q where q.workspace_id = ws and q.id = target_id and q.status = 'draft')
    or not exists (select 1 from public.team_quote_items i where i.workspace_id = ws and i.quote_id = target_id and i.qty = 3)
    or not exists (select 1 from public.team_quote_trash_state m where m.workspace_id = ws and m.quote_id = target_id
      and not m.trashed and m.revision = 15)
    or (select count(*) from public.team_quote_versions v where v.workspace_id = ws and v.quote_id = target_id) <> 4
    or (select v.snapshot_json from public.team_quote_versions v where v.workspace_id = ws and v.quote_id = target_id and v.version = 1)
      is distinct from original then
    raise exception 'Restore did not preserve status, items, or immutable history';
  end if;
end;
$$;

rollback;
