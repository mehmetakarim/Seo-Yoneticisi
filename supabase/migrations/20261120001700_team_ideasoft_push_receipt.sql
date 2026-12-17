-- Only the Edge Function confirms merchant writes. Desktop sessions cannot publish measurement events.
create function public.team_record_ideasoft_push(
  target_workspace uuid, target_sku text, target_event_key text,
  confirmed_at timestamptz default null, confirmed_product_id bigint default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  product_url text;
  result jsonb;
begin
  if target_workspace is null or target_sku is null or length(target_sku) not between 1 and 256
    or target_event_key is null or target_event_key !~ '^ideasoft:[0-9a-f]{64}$'
    or (confirmed_at is null) <> (confirmed_product_id is null)
    or confirmed_product_id <= 0
    or (confirmed_at is not null and (not isfinite(confirmed_at)
      or confirmed_at < clock_timestamp() - interval '7 days'
      or confirmed_at > clock_timestamp() + interval '5 minutes')) then
    raise exception 'Invalid IdeaSoft publication receipt' using errcode = '22023';
  end if;

  if confirmed_at is not null then
    select nullif(trim(c.facts->>'url'), '') into product_url from public.team_catalog c
    where c.workspace_id = target_workspace and c.sku = target_sku;
    if not found then
      raise exception 'IdeaSoft publication product missing from workspace catalog' using errcode = '22023';
    end if;
    insert into public.team_seo_work_events (workspace_id, event_key, occurred_at, sku, url, kind, reaches_store, payload)
    values (target_workspace, target_event_key, confirmed_at at time zone 'UTC', target_sku, product_url,
      'ideasoft_push', true, jsonb_build_object('product_id', confirmed_product_id))
    on conflict (workspace_id, event_key) do nothing;
  end if;

  select jsonb_build_object('id', e.payload->'product_id', 'pushed_at',
    to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) into result
  from public.team_seo_work_events e
  where e.workspace_id = target_workspace and e.event_key = target_event_key
    and e.sku = target_sku and e.kind = 'ideasoft_push' and e.reaches_store
    and (confirmed_product_id is null or e.payload->'product_id' = to_jsonb(confirmed_product_id));

  return result;
end;
$$;

revoke all on function public.team_record_ideasoft_push(uuid,text,text,timestamptz,bigint) from public, anon, authenticated;
grant execute on function public.team_record_ideasoft_push(uuid,text,text,timestamptz,bigint) to service_role;
