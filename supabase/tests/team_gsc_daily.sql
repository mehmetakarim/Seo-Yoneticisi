begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000321'),
  ('00000000-0000-0000-0000-000000000322'),
  ('00000000-0000-0000-0000-000000000323');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000321', 'Daily GSC fixture'),
  ('10000000-0000-0000-0000-000000000323', 'Isolated daily GSC fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000321', '00000000-0000-0000-0000-000000000321', 'editor'),
  ('10000000-0000-0000-0000-000000000321', '00000000-0000-0000-0000-000000000322', 'viewer'),
  ('10000000-0000-0000-0000-000000000323', '00000000-0000-0000-0000-000000000323', 'owner');

do $$
declare
  register_rpc text := 'public.team_gsc_register_daily_target(uuid,text,text,text,text)';
  pause_rpc text := 'public.team_gsc_pause_daily_target(uuid,uuid)';
  store_rpc text := 'public.team_gsc_store_daily(uuid,uuid,jsonb,timestamptz,boolean)';
begin
  if not has_function_privilege('authenticated', register_rpc, 'EXECUTE')
     or has_function_privilege('anon', register_rpc, 'EXECUTE')
     or has_function_privilege('service_role', register_rpc, 'EXECUTE')
     or not has_function_privilege('authenticated', pause_rpc, 'EXECUTE')
     or has_function_privilege('anon', pause_rpc, 'EXECUTE')
     or has_function_privilege('service_role', pause_rpc, 'EXECUTE')
     or not has_function_privilege('service_role', store_rpc, 'EXECUTE')
     or has_function_privilege('authenticated', store_rpc, 'EXECUTE')
     or has_function_privilege('anon', store_rpc, 'EXECUTE')
     or has_table_privilege('anon', 'public.team_gsc_daily_measurements', 'SELECT')
     or has_table_privilege('authenticated', 'public.team_gsc_daily_targets', 'INSERT')
     or has_table_privilege('authenticated', 'public.team_gsc_daily_measurements', 'UPDATE')
     or has_table_privilege('service_role', 'public.team_gsc_daily_measurements', 'INSERT') then
    raise exception 'GSC tracking roles have incorrect privileges';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000321';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000321';
  isolated uuid := '10000000-0000-0000-0000-000000000323';
  prop text := 'sc-domain:example.test';
  url text := 'https://www.example.test/product';
  first_id uuid;
begin
  first_id := public.team_gsc_register_daily_target(ws, prop, url, 'exact query');
  if first_id is null or first_id is distinct from public.team_gsc_register_daily_target(ws, prop, url, 'exact query', 'web') then
    raise exception 'The same exact target did not reuse its identity';
  end if;
  perform set_config('gsc_daily_test.target_id', first_id::text, true);
  if first_id = public.team_gsc_register_daily_target(ws, prop, url, 'Exact query') then
    raise exception 'Case-sensitive Search Analytics queries were combined';
  end if;

  begin
    perform public.team_gsc_register_daily_target(isolated, prop, url, 'exact query');
    raise exception 'An editor registered a target in another workspace';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_gsc_register_daily_target(ws, prop, 'https://user@www.example.test/private', 'exact query');
    raise exception 'A page URL with user information was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_gsc_register_daily_target(ws, prop, url, '   ');
    raise exception 'A whitespace-only query was accepted';
  exception when invalid_parameter_value then null;
  end;

  for i in 3..40 loop
    perform public.team_gsc_register_daily_target(ws, prop, url, 'query ' || i);
  end loop;
  begin
    perform public.team_gsc_register_daily_target(ws, prop, url, 'over limit');
    raise exception 'The workspace daily tracking limit was bypassed';
  exception when sqlstate 'PT409' then null;
  end;
  if (select count(*) from public.team_gsc_daily_targets) <> 40
     or first_id is distinct from public.team_gsc_register_daily_target(ws, prop, url, 'exact query') then
    raise exception 'A full workspace could not read or reuse its existing targets';
  end if;
end;
$$;

set local role service_role;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000321';
  isolated uuid := '10000000-0000-0000-0000-000000000323';
  target uuid := current_setting('gsc_daily_test.target_id')::uuid;
  current_day date := (now() at time zone 'America/Los_Angeles')::date;
  first_day date := current_day - 7;
  next_day date := current_day - 6;
  final_day date := current_day - 5;
  missing_day date := current_day - 4;
  first_capture timestamptz := now() - interval '3 hours';
  second_capture timestamptz := now() - interval '2 hours';
  third_capture timestamptz := now() - interval '1 hour';
  first_samples jsonb;
  upgrades jsonb;
begin
  first_samples := jsonb_build_array(
    jsonb_build_object('day', final_day, 'state', 'final', 'clicks', 2, 'impressions', 5, 'position', 4),
    jsonb_build_object('day', missing_day, 'state', 'missing', 'clicks', null, 'impressions', null, 'position', null),
    jsonb_build_object('day', first_day, 'state', 'provisional', 'clicks', 1, 'impressions', 4, 'position', 2.5),
    jsonb_build_object('day', next_day, 'state', 'pending')
  );
  if public.team_gsc_store_daily(ws, target, first_samples, first_capture, true) <> 4
     or public.team_gsc_store_daily(ws, target, first_samples, first_capture, true) <> 0 then
    raise exception 'The first collection was not committed exactly once';
  end if;

  begin
    perform public.team_gsc_store_daily(isolated, target, first_samples, first_capture, true);
    raise exception 'A daily target was collected under a different workspace';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_gsc_store_daily(ws, target, first_samples || jsonb_build_array(
      jsonb_build_object('day', first_day, 'state', 'pending')
    ), second_capture, true);
    raise exception 'Duplicate observations within a sample were accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_gsc_store_daily(ws, target, first_samples || jsonb_build_array(
      jsonb_build_object('day', current_day + 1, 'state', 'pending')
    ), second_capture, true);
    raise exception 'A future Search Console day was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_gsc_store_daily(ws, target, jsonb_build_array(
      jsonb_build_object('day', first_day, 'state', 'provisional', 'clicks', 3.5, 'impressions', 4, 'position', 2)
    ), second_capture, true);
    raise exception 'A fractional click count was accepted';
  exception when invalid_parameter_value then null;
  end;

  upgrades := jsonb_build_array(
    jsonb_build_object('day', first_day, 'state', 'final', 'clicks', 2, 'impressions', 4, 'position', 2),
    jsonb_build_object('day', next_day, 'state', 'provisional', 'clicks', 0, 'impressions', 4, 'position', 3),
    jsonb_build_object('day', final_day, 'state', 'missing'),
    jsonb_build_object('day', missing_day, 'state', 'final', 'clicks', 1, 'impressions', 6, 'position', 2)
  );
  if public.team_gsc_store_daily(ws, target, upgrades, second_capture, false) <> 3 then
    raise exception 'Stronger observations did not replace the expected three days';
  end if;
  if public.team_gsc_store_daily(ws, target, jsonb_build_array(
    jsonb_build_object('day', next_day, 'state', 'final', 'clicks', 4, 'impressions', 4, 'position', 3)
  ), first_capture, false) <> 0 then
    raise exception 'A stale final response overwrote a newer observation';
  end if;
  if public.team_gsc_store_daily(ws, target, jsonb_build_array(
    jsonb_build_object('day', first_day, 'state', 'provisional', 'clicks', 0, 'impressions', 2, 'position', 2),
    jsonb_build_object('day', next_day, 'state', 'missing')
  ), third_capture, true) <> 1 then
    raise exception 'A finalized missing result failed to clear provisional metrics or overwrote finalized data';
  end if;
  if public.team_gsc_store_daily(ws, target, first_samples, first_capture, true) <> 0 then
    raise exception 'An earlier retry overwrote a later result';
  end if;

  if not exists (select 1 from public.team_gsc_daily_measurements where workspace_id = ws and target_id = target
      and day = first_day and state = 'final' and clicks = 2 and captured_at = second_capture)
     or not exists (select 1 from public.team_gsc_daily_measurements where workspace_id = ws and target_id = target
      and day = next_day and state = 'missing' and clicks is null and impressions is null and position is null)
     or not exists (select 1 from public.team_gsc_daily_measurements where workspace_id = ws and target_id = target
      and day = final_day and state = 'final' and clicks = 2 and captured_at = first_capture)
     or not exists (select 1 from public.team_gsc_daily_measurements where workspace_id = ws and target_id = target
      and day = missing_day and state = 'final' and clicks = 1 and captured_at = second_capture)
     or (select last_collected_at from public.team_gsc_daily_targets where workspace_id = ws and id = target)
        is distinct from third_capture then
    raise exception 'Daily state or last successful scheduled collection was overwritten';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000322';
do $$
begin
  if (select count(*) from public.team_gsc_daily_targets) <> 40
     or (select count(*) from public.team_gsc_daily_measurements) <> 4 then
    raise exception 'The workspace viewer could not read its daily history';
  end if;
  begin
    perform public.team_gsc_register_daily_target('10000000-0000-0000-0000-000000000321',
      'sc-domain:example.test', 'https://www.example.test/product', 'exact query');
    raise exception 'A viewer registered a daily target';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_gsc_pause_daily_target('10000000-0000-0000-0000-000000000321', current_setting('gsc_daily_test.target_id')::uuid);
    raise exception 'A viewer paused a daily target';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000323';
do $$
begin
  if exists (select 1 from public.team_gsc_daily_targets) or exists (select 1 from public.team_gsc_daily_measurements) then
    raise exception 'A member of another workspace read private GSC targets or measurements';
  end if;
  if public.team_gsc_pause_daily_target('10000000-0000-0000-0000-000000000323', current_setting('gsc_daily_test.target_id')::uuid) then
    raise exception 'An owner found a target ID from another workspace';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000321';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000321';
  target uuid := current_setting('gsc_daily_test.target_id')::uuid;
  prop text := 'sc-domain:example.test';
  url text := 'https://www.example.test/product';
  replacement uuid;
begin
  if not public.team_gsc_pause_daily_target(ws, target) or not public.team_gsc_pause_daily_target(ws, target) then
    raise exception 'Pausing the same daily target was not idempotent';
  end if;
  if (select count(*) from public.team_gsc_daily_targets where slot is not null) <> 39
     or (select count(*) from public.team_gsc_daily_measurements where target_id = target) <> 4 then
    raise exception 'Pausing did not release a slot or removed measurement history';
  end if;
  replacement := public.team_gsc_register_daily_target(ws, prop, url, 'filled freed slot');
  begin
    perform public.team_gsc_register_daily_target(ws, prop, url, 'exact query');
    raise exception 'Resuming a paused target exceeded the active tracking limit';
  exception when sqlstate 'PT409' then null;
  end;
  if not public.team_gsc_pause_daily_target(ws, replacement) then
    raise exception 'The replacement target was not paused';
  end if;
end;
$$;

set local role service_role;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000321';
  target uuid := current_setting('gsc_daily_test.target_id')::uuid;
  observation jsonb := jsonb_build_array(jsonb_build_object(
    'day', (now() at time zone 'America/Los_Angeles')::date - 3, 'state', 'missing'));
begin
  if public.team_gsc_store_daily(ws, target, observation, now(), true) <> 0
     or (select last_collected_at from public.team_gsc_daily_targets where workspace_id = ws and id = target)
        is distinct from now() - interval '1 hour' then
    raise exception 'An in-progress collection did not preserve the paused schedule';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000321';
  target uuid := current_setting('gsc_daily_test.target_id')::uuid;
  resumed uuid;
begin
  resumed := public.team_gsc_register_daily_target(ws, 'sc-domain:example.test', 'https://www.example.test/product', 'exact query');
  if resumed is distinct from target
     or not exists (select 1 from public.team_gsc_daily_targets t where t.id = target and t.slot is not null and t.last_collected_at is null)
     or (select count(*) from public.team_gsc_daily_measurements where target_id = target) <> 4 then
    raise exception 'Resuming did not reuse the target, refresh the schedule, or retain the daily history';
  end if;
end;
$$;

rollback;
