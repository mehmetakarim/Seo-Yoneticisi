begin;

create function public.team_sync_contact_action(
  target_workspace uuid, operation_id uuid, target_contact uuid,
  expected_revision integer, occurred_at timestamptz, action text, fields jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  request_hash text;
  product_sku text;
  new_archived boolean;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Contact write access denied' using errcode = '42501';
  end if;
  if operation_id is null or target_contact is null or expected_revision is null or expected_revision < 1
    or occurred_at is null or not isfinite(occurred_at)
    or jsonb_typeof(fields) is distinct from 'object' then
    raise exception 'Invalid contact action' using errcode = '22023';
  end if;

  case action
    when 'tags' then
      if fields - 'tags' <> '{}'::jsonb or jsonb_typeof(fields->'tags') is distinct from 'array' then
        raise exception 'Invalid contact tags' using errcode = '22023';
      end if;
      if exists (select 1 from jsonb_array_elements(fields->'tags') as entries(value)
        where jsonb_typeof(entries.value) <> 'string') then
        raise exception 'Invalid contact tag' using errcode = '22023';
      end if;
    when 'link', 'unlink' then
      if fields - 'sku' <> '{}'::jsonb or jsonb_typeof(fields->'sku') is distinct from 'string' then
        raise exception 'Invalid product SKU' using errcode = '22023';
      end if;
      product_sku := regexp_replace(fields->>'sku', '^[[:space:]]+|[[:space:]]+$', '', 'g');
      if product_sku = '' then
        raise exception 'Product SKU is required' using errcode = '22023';
      end if;
    when 'archive' then
      if fields - 'archived' <> '{}'::jsonb or jsonb_typeof(fields->'archived') is distinct from 'boolean' then
        raise exception 'Invalid contact archive state' using errcode = '22023';
      end if;
      new_archived := (fields->>'archived')::boolean;
    else
      raise exception 'Unknown contact action' using errcode = '22023';
  end case;

  -- Separate contact actions from edits and events in the shared receipts table.
  request_hash := encode(sha256(convert_to(jsonb_build_array('contact_action', expected_revision,
    occurred_at at time zone 'UTC', action, fields)::text, 'UTF8')), 'hex');
  insert into team_private.contact_sync_receipts (workspace_id, operation_id, actor, contact_id, payload_hash)
  values (target_workspace, operation_id, actor_id, target_contact, request_hash)
  on conflict on constraint contact_sync_receipts_pkey do nothing;
  if not found then
    perform 1 from team_private.contact_sync_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_sync_contact_action.operation_id
      and r.actor = actor_id and r.contact_id = target_contact and r.payload_hash = request_hash;
    if not found then
      raise exception 'Operation identifier belongs to a different request' using errcode = '22023';
    end if;
    return operation_id;
  end if;

  -- Advance the parent revision so other team members see every committed change.
  update public.team_contacts c set revision = c.revision + 1,
    archived = coalesce(new_archived, c.archived)
  where c.workspace_id = target_workspace and c.id = target_contact and c.revision = expected_revision;
  if not found then
    raise exception 'Contact revision conflict' using errcode = 'PT409';
  end if;

  case action
    when 'tags' then
      delete from public.team_contact_tags t where t.workspace_id = target_workspace and t.contact_id = target_contact;
      insert into public.team_contact_tags (workspace_id, contact_id, tag)
      select distinct target_workspace, target_contact, normalized.tag
      from jsonb_array_elements_text(fields->'tags') as entries(value)
      cross join lateral (select regexp_replace(entries.value, '^[[:space:]]+|[[:space:]]+$', '', 'g') as tag) normalized
      where normalized.tag <> '';
    when 'link' then
      insert into public.team_contact_products (workspace_id, contact_id, sku, at)
      values (target_workspace, target_contact, product_sku, occurred_at)
      on conflict (workspace_id, contact_id, sku) do nothing;
    when 'unlink' then
      delete from public.team_contact_products p where p.workspace_id = target_workspace
        and p.contact_id = target_contact and p.sku = product_sku;
    else
      null;
  end case;
  return operation_id;
end;
$$;

revoke all on function public.team_sync_contact_action(uuid, uuid, uuid, integer, timestamptz, text, jsonb)
  from public, anon, service_role;
grant execute on function public.team_sync_contact_action(uuid, uuid, uuid, integer, timestamptz, text, jsonb)
  to authenticated;

commit;
