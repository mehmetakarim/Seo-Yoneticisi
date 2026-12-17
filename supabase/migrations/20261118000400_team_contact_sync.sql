create table team_private.contact_sync_receipts (
  workspace_id uuid not null references public.workspaces(id),
  operation_id uuid not null,
  actor uuid not null,
  contact_id uuid not null,
  payload_hash text not null,
  primary key (workspace_id, operation_id)
);
alter table team_private.contact_sync_receipts enable row level security;
revoke all on table team_private.contact_sync_receipts from public, anon, authenticated;

create function public.team_sync_contact(
  target_workspace uuid, operation_id uuid, target_contact uuid,
  expected_revision integer, fields jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  input public.team_contacts;
  saved uuid;
  request_hash text := md5(jsonb_build_object('revision', expected_revision, 'fields', fields)::text);
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Contact write access denied' using errcode = '42501';
  end if;
  insert into team_private.contact_sync_receipts (workspace_id, operation_id, actor, contact_id, payload_hash)
  values (target_workspace, operation_id, auth.uid(), target_contact, request_hash)
  on conflict on constraint contact_sync_receipts_pkey do nothing;
  if not found then
    select r.contact_id into saved from team_private.contact_sync_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_sync_contact.operation_id
      and r.actor = auth.uid() and r.contact_id = target_contact and r.payload_hash = request_hash;
    if not found then
      raise exception 'Operation identifier belongs to a different request' using errcode = '22023';
    end if;
    return saved;
  end if;

  input := jsonb_populate_record(null::public.team_contacts, fields);
  if nullif(trim(input.name), '') is null then
    raise exception 'Contact name is required' using errcode = '22023';
  end if;
  if expected_revision is null then
    insert into public.team_contacts
      (workspace_id, id, name, company, email, phone, channel, note, next_step_at, next_step_note)
    values (target_workspace, target_contact, input.name, input.company, input.email, input.phone,
      input.channel, input.note, input.next_step_at, input.next_step_note)
    returning id into saved;
  else
    update public.team_contacts c set name = input.name, company = input.company,
      email = input.email, phone = input.phone, channel = input.channel, note = input.note,
      next_step_at = input.next_step_at, next_step_note = input.next_step_note, revision = c.revision + 1
    where c.workspace_id = target_workspace and c.id = target_contact and c.revision = expected_revision
    returning c.id into saved;
    if not found then
      raise exception 'Contact revision conflict' using errcode = '40001';
    end if;
  end if;
  return saved;
end;
$$;

revoke all on function public.team_sync_contact(uuid, uuid, uuid, integer, jsonb) from public, anon;
grant execute on function public.team_sync_contact(uuid, uuid, uuid, integer, jsonb) to authenticated;
