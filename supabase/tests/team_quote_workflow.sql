begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000011');
insert into public.workspaces (id, name) values ('10000000-0000-0000-0000-000000000011', 'Quote workflow test');
insert into public.workspace_members (workspace_id, user_id, role)
values ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'editor');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000011';
  quote_id uuid;
  lines jsonb := '[{"name":"Test line","qty":2,"unit_price":100,"tax_rate":20}]';
begin
  quote_id := public.team_save_quote(ws, null, null, 'TEST-1', null, 'TRY', lines);
  begin
    perform public.team_save_quote(ws, quote_id, 0, 'STALE', null, 'TRY', '[]');
    raise exception 'Stale update succeeded';
  exception when serialization_failure then null;
  end;
  begin
    perform public.team_transition_quote(ws, quote_id, 1, 'won', '');
    raise exception 'Invalid transition succeeded';
  exception when invalid_parameter_value then null;
  end;
  perform public.team_transition_quote(ws, quote_id, 1, 'sent', '');
  perform public.team_transition_quote(ws, quote_id, 2, 'draft', '');
  perform public.team_save_quote(ws, quote_id, 3, 'TEST-1', null, 'TRY',
    '[{"name":"Updated line","qty":3,"unit_price":100,"tax_rate":20}]');
  perform public.team_transition_quote(ws, quote_id, 4, 'sent', '');
  perform public.team_transition_quote(ws, quote_id, 5, 'won', 'Test result');
  if (select snapshot_json #>> '{items,0,qty}' from public.team_quote_versions where workspace_id = ws and version = 1) <> '2'
     or (select snapshot_json #>> '{items,0,qty}' from public.team_quote_versions where workspace_id = ws and version = 2) <> '3'
     or not exists (select 1 from public.team_quotes where workspace_id = ws and id = quote_id and status = 'won' and close_reason = 'Test result')
     or (select count(*) from public.team_quote_versions where workspace_id = ws) <> 2 then
    raise exception 'Quote state or snapshot was not preserved';
  end if;
end;
$$;
rollback;
