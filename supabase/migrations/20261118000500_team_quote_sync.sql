create table team_private.quote_sync_receipts (
  workspace_id uuid not null references public.workspaces(id),
  operation_id uuid not null,
  actor uuid not null,
  payload_hash text not null,
  saved_revision integer not null,
  primary key (workspace_id, operation_id)
);
alter table team_private.quote_sync_receipts enable row level security;
revoke all on table team_private.quote_sync_receipts from public, anon, authenticated;

create function public.team_sync_quote(
  target_workspace uuid, operation_id uuid, target_quote uuid,
  expected_revision integer, fields jsonb, items jsonb
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  input public.team_quotes;
  saved_revision integer := coalesce(expected_revision + 1, 1);
  request_hash text := md5(jsonb_build_array(target_quote, expected_revision, fields, items)::text);
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Quote write access denied' using errcode = '42501';
  end if;
  if target_quote is null or (expected_revision is not null and expected_revision < 1) then
    raise exception 'Invalid quote identity or revision' using errcode = '22023';
  end if;

  insert into team_private.quote_sync_receipts (workspace_id, operation_id, actor, payload_hash, saved_revision)
  values (target_workspace, operation_id, auth.uid(), request_hash, saved_revision)
  on conflict on constraint quote_sync_receipts_pkey do nothing;
  if not found then
    select r.saved_revision into saved_revision from team_private.quote_sync_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_sync_quote.operation_id
      and r.actor = auth.uid() and r.payload_hash = request_hash;
    if not found then
      raise exception 'Operation identifier belongs to a different request' using errcode = '22023';
    end if;
    return saved_revision;
  end if;

  input := jsonb_populate_record(null::public.team_quotes, fields);
  if nullif(trim(input.no), '') is null or input.currency is null
    or (input.fx_rate is not null and not (input.fx_rate > 0 and input.fx_rate < 'Infinity'::numeric)) then
    raise exception 'Invalid quote fields' using errcode = '22023';
  end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 500 then
    raise exception 'Invalid quote items' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(items) as line(id uuid, name text, qty numeric, unit_price numeric, tax_rate numeric, cost numeric)
    where line.id is null or nullif(trim(line.name), '') is null
      or line.qty is null or not (line.qty > 0 and line.qty < 'Infinity'::numeric)
      or line.unit_price is null or not (line.unit_price >= 0 and line.unit_price < 'Infinity'::numeric)
      or line.tax_rate is null or not (line.tax_rate between 0 and 100)
      or (line.cost is not null and not (line.cost >= 0 and line.cost < 'Infinity'::numeric))
  ) then
    raise exception 'Invalid quote item values' using errcode = '22023';
  end if;

  if expected_revision is null then
    insert into public.team_quotes (workspace_id, id, no, contact_id, currency, fx_rate, fx_date, valid_until, note)
    values (target_workspace, target_quote, trim(input.no), input.contact_id, input.currency,
      input.fx_rate, input.fx_date, input.valid_until, coalesce(input.note, ''));
  else
    update public.team_quotes q set no = trim(input.no), contact_id = input.contact_id, currency = input.currency,
      fx_rate = input.fx_rate, fx_date = input.fx_date, valid_until = input.valid_until,
      note = coalesce(input.note, ''), revision = q.revision + 1
    where q.workspace_id = target_workspace and q.id = target_quote
      and q.revision = expected_revision and q.status = 'draft';
    if not found then
      raise exception 'Revision conflict or quote is no longer a draft' using errcode = '40001';
    end if;
    delete from public.team_quote_items where workspace_id = target_workspace and quote_id = target_quote;
  end if;

  insert into public.team_quote_items (workspace_id, quote_id, id, sku, name, qty, unit_price, tax_rate, cost, sort)
  select target_workspace, target_quote, (line.value->>'id')::uuid,
    nullif(trim(line.value->>'sku'), ''), trim(line.value->>'name'), (line.value->>'qty')::numeric,
    (line.value->>'unit_price')::numeric, (line.value->>'tax_rate')::numeric,
    (line.value->>'cost')::numeric, (line.ordinality - 1)::integer
  from jsonb_array_elements(items) with ordinality as line(value, ordinality);
  return saved_revision;
end;
$$;

revoke all on function public.team_sync_quote(uuid, uuid, uuid, integer, jsonb, jsonb) from public, anon;
grant execute on function public.team_sync_quote(uuid, uuid, uuid, integer, jsonb, jsonb) to authenticated;
