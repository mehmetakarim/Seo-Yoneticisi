begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000015'), ('00000000-0000-0000-0000-000000000016');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000015', 'Quote sync test');
insert into public.workspace_members (workspace_id, user_id, role)
values ('10000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000015', 'editor'),
  ('10000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000016', 'viewer');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000015';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000015';
  quote uuid := '20000000-0000-0000-0000-000000000015';
  create_op uuid := '30000000-0000-0000-0000-000000000015';
  edit_op uuid := '30000000-0000-0000-0000-000000000016';
  retry_op uuid := '30000000-0000-0000-0000-000000000017';
  fields jsonb := '{"no":"SYNC-15","currency":"USD","fx_rate":40,"valid_until":"2026-12-01","note":"Test"}';
  lines jsonb := '[{"id":"40000000-0000-0000-0000-000000000015","name":"Test line","qty":2,"unit_price":100,"tax_rate":20}]';
begin
  if public.team_sync_quote(ws, create_op, quote, null, fields, lines) <> 1
     or public.team_sync_quote(ws, create_op, quote, null, fields, lines) <> 1 then
    raise exception 'Create replay did not return revision one';
  end if;
  if public.team_sync_quote(ws, edit_op, quote, 1, fields, lines) <> 2
     or public.team_sync_quote(ws, edit_op, quote, 1, fields, lines) <> 2 then
    raise exception 'Edit replay did not return revision two';
  end if;
  begin
    perform public.team_sync_quote(ws, edit_op, quote, 1, fields, '[]');
    raise exception 'Changed replay succeeded';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_sync_quote(ws, retry_op, quote, 1, fields, lines);
    raise exception 'Stale edit succeeded';
  exception when sqlstate 'PT409' then null;
  end;
  if public.team_sync_quote(ws, retry_op, quote, 2, fields, lines) <> 3 then
    raise exception 'Failed operation prevented retry';
  end if;
  perform public.team_transition_quote(ws, quote, 3, 'sent', '');
  begin
    perform public.team_sync_quote(ws, gen_random_uuid(), quote, 4, fields, '[]');
    raise exception 'Sent quote was modified';
  exception when sqlstate 'PT409' then null;
  end;
  if not exists (select 1 from public.team_quotes where workspace_id = ws and id = quote
    and revision = 4 and note = 'Test' and fx_rate = 40 and valid_until = date '2026-12-01')
    or (select count(*) from public.team_quote_items where workspace_id = ws and quote_id = quote) <> 1 then
    raise exception 'Quote data was not preserved';
  end if;
end;
$$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000016';
do $$
begin
  begin
    perform public.team_sync_quote('10000000-0000-0000-0000-000000000015',
      gen_random_uuid(), gen_random_uuid(), null, '{"no":"VIEWER","currency":"USD"}', '[]');
    raise exception 'Viewer wrote a quote';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
