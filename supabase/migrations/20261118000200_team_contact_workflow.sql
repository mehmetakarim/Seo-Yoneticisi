create function public.team_contact_action(
  target_workspace uuid, target_contact uuid, expected_revision integer,
  action text, payload jsonb
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Contact write access denied' using errcode = '42501';
  end if;

  update public.team_contacts set revision = revision + 1,
    last_contact_at = case when action = 'event' then now() else last_contact_at end,
    next_step_at = case when action = 'event' then (payload->>'next_step_at')::date else next_step_at end,
    next_step_note = case when action = 'event' then coalesce(payload->>'next_step_note', '') else next_step_note end
  where workspace_id = target_workspace and id = target_contact and revision = expected_revision;
  if not found then
    raise exception 'Contact revision conflict' using errcode = '40001';
  end if;

  case action
    when 'event' then
      if not coalesce(payload->>'kind' in ('call', 'email', 'meeting', 'note', 'followup_done'), false) then
        raise exception 'Invalid contact event kind' using errcode = '22023';
      end if;
      insert into public.team_contact_events (workspace_id, contact_id, at, kind, note)
      values (target_workspace, target_contact, now(), payload->>'kind', coalesce(payload->>'note', ''));
    when 'tags' then
      delete from public.team_contact_tags where workspace_id = target_workspace and contact_id = target_contact;
      insert into public.team_contact_tags (workspace_id, contact_id, tag)
      select distinct target_workspace, target_contact, trim(tag)
      from jsonb_array_elements_text(payload->'tags') as tags(tag)
      where trim(tag) <> '';
    when 'link' then
      insert into public.team_contact_products (workspace_id, contact_id, sku, at)
      values (target_workspace, target_contact, nullif(trim(payload->>'sku'), ''), now())
      on conflict (workspace_id, contact_id, sku) do nothing;
    when 'unlink' then
      delete from public.team_contact_products
      where workspace_id = target_workspace and contact_id = target_contact and sku = payload->>'sku';
    else
      raise exception 'Unknown contact action' using errcode = '22023';
  end case;
end;
$$;

revoke all on function public.team_contact_action(uuid, uuid, integer, text, jsonb) from public, anon;
grant execute on function public.team_contact_action(uuid, uuid, integer, text, jsonb) to authenticated;
