create table public.team_gsc_daily_targets (
  workspace_id uuid not null references public.workspaces(id),
  id uuid not null default gen_random_uuid(),
  property text not null check (length(property) between 1 and 2048),
  page text not null check (length(page) between 1 and 2048),
  query text not null check (length(query) between 1 and 1024),
  search_type text not null default 'web' check (search_type = 'web'),
  target_key bytea not null check (octet_length(target_key) = 32),
  slot integer check (slot between 1 and 40),
  last_collected_at timestamptz,
  primary key (workspace_id, id),
  unique (workspace_id, target_key),
  unique (workspace_id, slot)
);

create index team_gsc_daily_targets_due on public.team_gsc_daily_targets
  (workspace_id, last_collected_at asc nulls first, id) where slot is not null;

create table public.team_gsc_daily_measurements (
  workspace_id uuid not null,
  target_id uuid not null,
  day date not null,
  state text not null check (state in ('final', 'provisional', 'missing', 'pending')),
  clicks bigint,
  impressions bigint,
  position double precision,
  captured_at timestamptz not null,
  primary key (workspace_id, target_id, day),
  foreign key (workspace_id, target_id) references public.team_gsc_daily_targets(workspace_id, id) on delete cascade,
  check (
    (state in ('final', 'provisional') and clicks is not null and impressions is not null and position is not null
      and clicks between 0 and impressions and impressions <= 9007199254740991 and position between 0 and 1000000)
    or (state in ('missing', 'pending') and clicks is null and impressions is null and position is null)
  )
);

alter table public.team_gsc_daily_targets enable row level security;
alter table public.team_gsc_daily_measurements enable row level security;
revoke all on public.team_gsc_daily_targets, public.team_gsc_daily_measurements from public, anon, authenticated, service_role;
grant select on public.team_gsc_daily_targets, public.team_gsc_daily_measurements to authenticated, service_role;
create policy read_team_gsc_daily_targets on public.team_gsc_daily_targets for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy read_team_gsc_daily_measurements on public.team_gsc_daily_measurements for select to authenticated
  using (team_private.can_access(workspace_id, false));

create function public.team_gsc_register_daily_target(
  target_workspace uuid, target_property text, target_page text, target_query text, target_search_type text default 'web'
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  fingerprint bytea;
  existing record;
  free_slot integer;
  result uuid;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'GSC daily tracking access denied' using errcode = '42501';
  end if;
  if target_property is null or length(target_property) not between 1 and 2048
     or target_property ~ '[[:space:][:cntrl:]]'
     or target_property !~ '^(sc-domain:[a-zA-Z0-9][a-zA-Z0-9.-]*$|https?://[^/@?#]+([/?#]|$))'
     or target_page is null or length(target_page) not between 1 and 2048
     or target_page ~ '[[:space:][:cntrl:]]' or target_page !~ '^https?://[^/@?#]+([/?#]|$)'
     or target_query is null or length(target_query) not between 1 and 1024 or target_query !~ '[^[:space:]]'
     or target_query ~ '[[:cntrl:]]' or target_search_type is distinct from 'web' then
    raise exception 'Invalid GSC daily tracking target' using errcode = '22023';
  end if;

  fingerprint := sha256(convert_to(jsonb_build_array(target_property, target_page, target_query, target_search_type)::text, 'UTF8'));
  -- The lock serializes slot allocation under Read Committed. The unique bounded slots enforce the cap at any isolation level.
  perform pg_advisory_xact_lock(hashtextextended(target_workspace::text, 32));
  select t.id, t.property, t.page, t.query, t.search_type, t.slot into existing
  from public.team_gsc_daily_targets t where t.workspace_id = target_workspace and t.target_key = fingerprint;
  if found then
    if (existing.property, existing.page, existing.query, existing.search_type)
      is distinct from (target_property, target_page, target_query, target_search_type) then
      raise exception 'GSC daily tracking target identity collision' using errcode = '22023';
    end if;
    if existing.slot is not null then return existing.id; end if;
  end if;

  select n into free_slot from generate_series(1, 40) n
  where not exists (select 1 from public.team_gsc_daily_targets t where t.workspace_id = target_workspace and t.slot = n)
  order by n limit 1;
  if free_slot is null then
    raise exception 'Daily GSC tracking limit reached' using errcode = 'PT409';
  end if;

  if existing.id is not null then
    update public.team_gsc_daily_targets t set slot = free_slot, last_collected_at = null
    where t.workspace_id = target_workspace and t.id = existing.id;
    return existing.id;
  end if;

  insert into public.team_gsc_daily_targets (workspace_id, property, page, query, search_type, target_key, slot)
  values (target_workspace, target_property, target_page, target_query, target_search_type, fingerprint, free_slot)
  returning id into result;
  return result;
end;
$$;

create function public.team_gsc_pause_daily_target(target_workspace uuid, target_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'GSC daily tracking access denied' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target_workspace::text, 32));
  update public.team_gsc_daily_targets t set slot = null
  where t.workspace_id = target_workspace and t.id = target_id and t.slot is not null;
  return found or exists (select 1 from public.team_gsc_daily_targets t where t.workspace_id = target_workspace and t.id = target_id);
end;
$$;

create function public.team_gsc_store_daily(
  target_workspace uuid, target_id uuid, samples jsonb, collected_at timestamptz, mark_refreshed boolean default false
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  observed_day date;
  active_slot integer;
  affected integer;
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'GSC daily collection access denied' using errcode = '42501';
  end if;
  if target_workspace is null or target_id is null or mark_refreshed is null
     or collected_at is null or not isfinite(collected_at) or collected_at > clock_timestamp() + interval '5 minutes'
     or jsonb_typeof(samples) is distinct from 'array' then
    raise exception 'Invalid GSC daily collection' using errcode = '22023';
  end if;
  if jsonb_array_length(samples) not between 1 and 62 then
    raise exception 'Invalid GSC daily sample count' using errcode = '22023';
  end if;

  observed_day := (collected_at at time zone 'America/Los_Angeles')::date;
  if exists (select 1 from jsonb_array_elements(samples) s(value) where jsonb_typeof(s.value) <> 'object') then
    raise exception 'Invalid GSC daily sample' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(samples) s(value)
    where s.value - array['day', 'state', 'clicks', 'impressions', 'position'] <> '{}'::jsonb
       or jsonb_typeof(s.value->'day') is distinct from 'string'
       or s.value->>'day' !~ '^\d{4}-\d{2}-\d{2}$'
       or jsonb_typeof(s.value->'state') is distinct from 'string'
       or s.value->>'state' not in ('final', 'provisional', 'missing', 'pending')
       or case when s.value->>'state' in ('final', 'provisional') then
         jsonb_typeof(s.value->'clicks') is distinct from 'number'
         or jsonb_typeof(s.value->'impressions') is distinct from 'number'
         or jsonb_typeof(s.value->'position') is distinct from 'number'
       else
         coalesce(jsonb_typeof(s.value->'clicks'), 'null') <> 'null'
         or coalesce(jsonb_typeof(s.value->'impressions'), 'null') <> 'null'
         or coalesce(jsonb_typeof(s.value->'position'), 'null') <> 'null'
       end
  ) then
    raise exception 'Invalid GSC daily sample' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(samples) as s(day date, clicks numeric, impressions numeric, position numeric)
    where s.day not between date '2000-01-01' and observed_day or s.clicks < 0 or s.clicks > s.impressions
       or s.impressions > 9007199254740991 or s.clicks <> trunc(s.clicks) or s.impressions <> trunc(s.impressions)
       or s.position not between 0 and 1000000
  ) or (select count(distinct s.value->>'day') from jsonb_array_elements(samples) s(value)) <> jsonb_array_length(samples) then
    raise exception 'Invalid GSC daily measurements' using errcode = '22023';
  end if;

  select t.slot into active_slot from public.team_gsc_daily_targets t
  where t.workspace_id = target_workspace and t.id = target_id for update;
  if not found then
    raise exception 'GSC daily target unavailable' using errcode = '42501';
  end if;
  if active_slot is null then return 0; end if;

  insert into public.team_gsc_daily_measurements as measured
    (workspace_id, target_id, day, state, clicks, impressions, position, captured_at)
  select target_workspace, target_id, s.day, s.state, s.clicks, s.impressions, s.position, collected_at
  from jsonb_to_recordset(samples) as s(day date, state text, clicks numeric, impressions numeric, position double precision)
  order by s.day
  on conflict on constraint team_gsc_daily_measurements_pkey do update set
    state = excluded.state, clicks = excluded.clicks, impressions = excluded.impressions,
    position = excluded.position, captured_at = excluded.captured_at
  where measured.state <> 'final' and (
    (excluded.captured_at > measured.captured_at and excluded.state = measured.state)
    or (excluded.captured_at >= measured.captured_at and (
      excluded.state = 'final'
      or excluded.state = 'missing' and measured.state in ('pending', 'provisional')
      or excluded.state = 'provisional' and measured.state = 'pending'
    ))
  );
  get diagnostics affected = row_count;

  if mark_refreshed then
    update public.team_gsc_daily_targets t set last_collected_at = collected_at
    where t.workspace_id = target_workspace and t.id = target_id and t.slot is not null
      and (t.last_collected_at is null or t.last_collected_at < collected_at);
  end if;
  return affected;
exception when invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
  raise exception 'Invalid GSC daily measurements' using errcode = '22023';
end;
$$;

revoke all on function public.team_gsc_register_daily_target(uuid, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.team_gsc_register_daily_target(uuid, text, text, text, text) to authenticated;
revoke all on function public.team_gsc_pause_daily_target(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.team_gsc_pause_daily_target(uuid, uuid) to authenticated;
revoke all on function public.team_gsc_store_daily(uuid, uuid, jsonb, timestamptz, boolean) from public, anon, authenticated, service_role;
grant execute on function public.team_gsc_store_daily(uuid, uuid, jsonb, timestamptz, boolean) to service_role;
