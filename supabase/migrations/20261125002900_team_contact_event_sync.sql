begin;

create function public.team_sync_contact_event(
  target_workspace uuid, operation_id uuid, target_contact uuid,
  expected_revision integer, occurred_at timestamptz, fields jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  request_hash text;
  next_step date;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Contact write access denied' using errcode = '42501';
  end if;
  if operation_id is null or target_contact is null or expected_revision is null or expected_revision < 1
    or occurred_at is null or not isfinite(occurred_at)
    or fields is null or jsonb_typeof(fields) <> 'object'
    or fields - array['kind', 'note', 'next_step_at', 'next_step_note'] <> '{}'::jsonb
    or not coalesce(fields->>'kind' in ('call', 'email', 'meeting', 'note', 'followup_done'), false)
    or coalesce(jsonb_typeof(fields->'note') not in ('string', 'null'), false)
    or coalesce(jsonb_typeof(fields->'next_step_note') not in ('string', 'null'), false)
    or coalesce(jsonb_typeof(fields->'next_step_at') not in ('string', 'null'), false)
    or coalesce(fields->>'next_step_at' !~ '^\d{4}-\d{2}-\d{2}$', false) then
    raise exception 'Invalid contact event' using errcode = '22023';
  end if;
  next_step := (fields->>'next_step_at')::date;

  -- Distinguish an event from a contact edit in the shared receipts table. Normalize the
  -- occurrence to UTC so changes to the request session's time zone do not affect replay.
  request_hash := encode(sha256(convert_to(jsonb_build_array('contact_event', expected_revision,
    occurred_at at time zone 'UTC', fields)::text, 'UTF8')), 'hex');
  insert into team_private.contact_sync_receipts (workspace_id, operation_id, actor, contact_id, payload_hash)
  values (target_workspace, operation_id, actor_id, target_contact, request_hash)
  on conflict on constraint contact_sync_receipts_pkey do nothing;
  if not found then
    perform 1 from team_private.contact_sync_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_sync_contact_event.operation_id
      and r.actor = actor_id and r.contact_id = target_contact and r.payload_hash = request_hash;
    if not found then
      raise exception 'Operation identifier belongs to a different request' using errcode = '22023';
    end if;
    return operation_id;
  end if;

  -- A contact event also sets or clears the next step. Apply that choice only to the
  -- revision reviewed by the caller, and keep the most recent actual contact timestamp.
  update public.team_contacts c set revision = c.revision + 1,
    last_contact_at = greatest(c.last_contact_at, occurred_at), next_step_at = next_step,
    next_step_note = coalesce(fields->>'next_step_note', '')
  where c.workspace_id = target_workspace and c.id = target_contact and c.revision = expected_revision;
  if not found then
    raise exception 'Contact revision conflict' using errcode = 'PT409';
  end if;

  insert into public.team_contact_events (workspace_id, id, contact_id, at, kind, note)
  values (target_workspace, operation_id, target_contact, occurred_at, fields->>'kind', coalesce(fields->>'note', ''));
  return operation_id;
end;
$$;

revoke all on function public.team_sync_contact_event(uuid, uuid, uuid, integer, timestamptz, jsonb) from public, anon, service_role;
grant execute on function public.team_sync_contact_event(uuid, uuid, uuid, integer, timestamptz, jsonb) to authenticated;

commit;
