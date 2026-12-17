begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000a3');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-0000000000a1', 'Status fixture'),
  ('10000000-0000-0000-0000-0000000000a2', 'Other status fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'viewer'),
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'editor'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'viewer'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3', 'owner');

do $$
begin
  if not has_table_privilege('authenticated', 'public.team_member_status', 'select')
    or has_table_privilege('authenticated', 'public.team_member_status', 'insert,update,delete,truncate')
    or has_table_privilege('anon', 'public.team_member_status', 'select')
    or has_function_privilege('anon', 'public.team_touch_member_status(uuid,text)', 'execute')
    or has_function_privilege('service_role', 'public.team_touch_member_status(uuid,text)', 'execute') then
    raise exception 'Unexpected status table or RPC privileges';
  end if;
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'team_member_status') then
    raise exception 'Status table was not added to Realtime';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000a1';
  other_ws uuid := '10000000-0000-0000-0000-0000000000a2';
  peer uuid := '00000000-0000-0000-0000-0000000000a2';
  created jsonb;
  changed jsonb;
  before_clock timestamptz := clock_timestamp();
begin
  created := public.team_touch_member_status(ws);
  if created - 'last_seen_at' is distinct from jsonb_build_object(
    'workspace_id', ws, 'user_id', auth.uid(), 'status', 'available'
  ) or coalesce((created->>'last_seen_at')::timestamptz between before_clock and clock_timestamp(), false) is false then
    raise exception 'Default heartbeat did not return the current authenticated member and server time';
  end if;

  changed := public.team_touch_member_status(ws, 'busy');
  if changed->>'status' is distinct from 'busy'
    or (changed->>'last_seen_at')::timestamptz < (created->>'last_seen_at')::timestamptz
    or public.team_touch_member_status(ws, null) is distinct from changed
    or public.team_touch_member_status(ws, 'busy') is distinct from changed then
    raise exception 'Another device heartbeat or identical status changed the persisted preference or clock';
  end if;
  if public.team_touch_member_status(other_ws, 'in_meeting')->>'status' is distinct from 'in_meeting'
    or (select status from public.team_member_status where workspace_id = ws and user_id = auth.uid()) is distinct from 'busy' then
    raise exception 'The same account shared its status across workspaces';
  end if;
  begin
    perform public.team_touch_member_status(ws, 'offline');
    raise exception 'Invalid explicit availability was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_touch_member_status(null, 'available');
    raise exception 'NULL workspace was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    insert into public.team_member_status (workspace_id, user_id, status) values (ws, peer, 'on_break');
    raise exception 'A member directly spoofed a colleague status';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
update public.team_member_status set last_seen_at = clock_timestamp() - interval '35 seconds'
  where workspace_id = '10000000-0000-0000-0000-0000000000a1';

set local role authenticated;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000a1';
  touched jsonb;
  old_seen timestamptz;
begin
  select last_seen_at into strict old_seen from public.team_member_status where workspace_id = ws;
  touched := public.team_touch_member_status(ws);
  if touched->>'status' is distinct from 'busy' or (touched->>'last_seen_at')::timestamptz <= old_seen then
    raise exception 'An aged heartbeat did not advance server time while preserving the status';
  end if;
end;
$$;

reset role;
update public.team_member_status set last_seen_at = clock_timestamp() + interval '2 minutes'
  where workspace_id = '10000000-0000-0000-0000-0000000000a1';

set local role authenticated;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000a1';
  previous_seen timestamptz;
  first_change jsonb;
  second_change jsonb;
begin
  select last_seen_at into strict previous_seen from public.team_member_status where workspace_id = ws;
  first_change := public.team_touch_member_status(ws, 'available');
  second_change := public.team_touch_member_status(ws, 'busy');
  if first_change->>'status' is distinct from 'available'
    or (first_change->>'last_seen_at')::timestamptz is distinct from previous_seen + interval '1 microsecond'
    or second_change->>'status' is distinct from 'busy'
    or (second_change->>'last_seen_at')::timestamptz is distinct from previous_seen + interval '2 microseconds' then
    raise exception 'Each accepted status change must strictly advance the stored clock';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000a1';
  other_ws uuid := '10000000-0000-0000-0000-0000000000a2';
  saved jsonb;
begin
  if (select count(*) from public.team_member_status) <> 1
    or (select status from public.team_member_status where workspace_id = ws) is distinct from 'busy' then
    raise exception 'Workspace status visibility is incorrect';
  end if;
  saved := public.team_touch_member_status(ws, 'on_break');
  if saved->>'status' is distinct from 'on_break'
    or (select count(*) from public.team_member_status) <> 2 then
    raise exception 'An editor failed to set their own status without modifying their colleague';
  end if;
  begin
    perform public.team_touch_member_status(other_ws, 'available');
    raise exception 'A nonmember could change a status for another workspace';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
do $$
begin
  if exists (select 1 from public.team_member_status where workspace_id = '10000000-0000-0000-0000-0000000000a1')
    or (select status from public.team_member_status) is distinct from 'in_meeting' then
    raise exception 'Status leaked into a different workspace';
  end if;
end;
$$;

reset role;
delete from public.workspace_members where workspace_id = '10000000-0000-0000-0000-0000000000a1'
  and user_id = '00000000-0000-0000-0000-0000000000a1';
do $$
begin
  if (select count(*) from public.team_member_status where user_id = '00000000-0000-0000-0000-0000000000a1') <> 1
    or exists (select 1 from public.team_member_status where workspace_id = '10000000-0000-0000-0000-0000000000a1'
      and user_id = '00000000-0000-0000-0000-0000000000a1') then
    raise exception 'Removed membership did not clear only its own status';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$
begin
  if exists (select 1 from public.team_member_status where workspace_id = '10000000-0000-0000-0000-0000000000a1') then
    raise exception 'Former member retained status visibility';
  end if;
  begin
    perform public.team_touch_member_status('10000000-0000-0000-0000-0000000000a1');
    raise exception 'Former member retained heartbeat access';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
