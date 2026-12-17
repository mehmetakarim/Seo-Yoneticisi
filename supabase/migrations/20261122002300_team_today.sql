begin;

create table public.team_today_decisions (
  workspace_id uuid not null references public.workspaces(id),
  kind text not null check (kind in ('product', 'page', 'contact', 'query')),
  reference text not null check (trim(reference) <> '' and octet_length(reference) <= 2048),
  revision bigint not null check (revision > 0),
  action text not null check (action in ('done', 'dismiss', 'snooze', 'restore')),
  until_day date,
  occurred_at timestamp not null,
  analyzed_at text,
  actor uuid not null,
  primary key (workspace_id, kind, reference),
  check ((action = 'snooze') = (until_day is not null)),
  check ((action = 'done') = (analyzed_at is not null))
);
alter table public.team_today_decisions enable row level security;
revoke all on public.team_today_decisions from public, anon, authenticated;
grant select on public.team_today_decisions to authenticated;
create policy read_today_decisions on public.team_today_decisions for select to authenticated
  using (team_private.can_access(workspace_id, false));

create table team_private.today_decision_receipts (
  workspace_id uuid not null references public.workspaces(id),
  operation_id uuid not null,
  actor uuid not null,
  request_hash bytea not null,
  result jsonb,
  primary key (workspace_id, operation_id)
);
alter table team_private.today_decision_receipts enable row level security;
revoke all on team_private.today_decision_receipts from public, anon, authenticated, service_role;

create function public.team_sync_today_decision(
  target_workspace uuid, operation_id uuid, target_kind text, target_reference text,
  expected_revision bigint, decision text, until_day date, analysis_marker text,
  acted_at timestamptz, record_store_change boolean, contact_revision bigint default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  action_at timestamp := acted_at at time zone 'UTC';
  fingerprint bytea;
  saved jsonb;
  canonical_url text;
  contact_id uuid;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Today write access denied' using errcode = '42501';
  end if;
  if operation_id is null or target_kind is null or target_kind not in ('product', 'page', 'contact', 'query')
    or target_reference is null or trim(target_reference) = '' or octet_length(target_reference) > 2048
    or (expected_revision is not null and expected_revision <= 0)
    or decision is null or decision not in ('done', 'dismiss', 'snooze', 'restore')
    or (decision = 'snooze') <> (until_day is not null)
    or (until_day is not null and not isfinite(until_day))
    or (decision = 'done') <> (analysis_marker is not null)
    or length(analysis_marker) > 64
    or acted_at is null or not isfinite(acted_at) or acted_at > clock_timestamp() + interval '5 minutes'
    or record_store_change is null or (record_store_change and (decision <> 'done' or target_kind <> 'product'))
    or ((decision = 'done' and target_kind = 'contact') <> (contact_revision is not null))
    or (contact_revision is not null and contact_revision not between 1 and 2147483647)
    or (target_kind = 'contact' and target_reference !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$') then
    raise exception 'Invalid Today decision' using errcode = '22023';
  end if;

  fingerprint := sha256(convert_to(jsonb_build_array(target_kind, target_reference, expected_revision,
    decision, until_day, analysis_marker, action_at, record_store_change, contact_revision)::text, 'UTF8'));

  insert into team_private.today_decision_receipts (workspace_id, operation_id, actor, request_hash)
  values (target_workspace, operation_id, actor_id, fingerprint)
  on conflict on constraint today_decision_receipts_pkey do nothing;
  if not found then
    select r.result into saved from team_private.today_decision_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_sync_today_decision.operation_id
      and r.actor = actor_id and r.request_hash = fingerprint;
    if not found then
      raise exception 'Operation identifier belongs to a different Today decision' using errcode = '22023';
    end if;
    return saved;
  end if;

  if expected_revision is null then
    insert into public.team_today_decisions as d
      (workspace_id, kind, reference, revision, action, until_day, occurred_at, analyzed_at, actor)
    values (target_workspace, target_kind, target_reference, 1, decision, until_day, action_at, analysis_marker, actor_id)
    on conflict on constraint team_today_decisions_pkey do nothing
    returning to_jsonb(d) into saved;
  else
    update public.team_today_decisions d set revision = d.revision + 1, action = decision,
      until_day = team_sync_today_decision.until_day, occurred_at = action_at, analyzed_at = analysis_marker, actor = actor_id
    where d.workspace_id = target_workspace and d.kind = target_kind and d.reference = target_reference
      and d.revision = expected_revision
    returning to_jsonb(d) into saved;
  end if;
  if not found then raise exception 'Today revision conflict' using errcode = 'PT409'; end if;

  if decision = 'done' and target_kind = 'product' then
    select nullif(trim(c.facts->>'url'), '') into canonical_url from public.team_catalog c
    where c.workspace_id = target_workspace and c.sku = target_reference and c.active for share;
    if not found then raise exception 'Catalog product is missing or inactive' using errcode = 'PT409'; end if;
    if record_store_change then
      insert into public.team_seo_work_events (workspace_id, event_key, occurred_at, sku, url, kind, reaches_store, payload)
      values (target_workspace, 'today:' || operation_id, action_at, target_reference, canonical_url, 'manual_done', true,
        jsonb_build_object('operation_id', operation_id));
    end if;
  elsif decision = 'done' and target_kind = 'contact' then
    contact_id := target_reference::uuid;
    update public.team_contacts c set revision = c.revision + 1,
      last_contact_at = greatest(c.last_contact_at, acted_at), next_step_at = null, next_step_note = ''
    where c.workspace_id = target_workspace and c.id = contact_id
      and c.revision = contact_revision and not c.archived;
    if not found then raise exception 'Contact revision conflict' using errcode = 'PT409'; end if;
    insert into public.team_contact_events (workspace_id, contact_id, at, kind)
    values (target_workspace, contact_id, acted_at, 'followup_done');
  end if;

  update team_private.today_decision_receipts r set result = saved
  where r.workspace_id = target_workspace and r.operation_id = team_sync_today_decision.operation_id;
  return saved;
end;
$$;

revoke all on function public.team_sync_today_decision(uuid,uuid,text,text,bigint,text,date,text,timestamptz,boolean,bigint) from public, anon;
grant execute on function public.team_sync_today_decision(uuid,uuid,text,text,bigint,text,date,text,timestamptz,boolean,bigint) to authenticated;
alter publication supabase_realtime add table public.team_today_decisions;

notify pgrst, 'reload schema';
commit;
