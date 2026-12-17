create function public.team_save_quote(
  target_workspace uuid, target_quote uuid, expected_revision integer,
  quote_no text, customer uuid, currency_code text, items jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  saved_id uuid;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Quote write access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 500 then
    raise exception 'Invalid quote items' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(items) as line(name text, qty numeric, unit_price numeric, tax_rate numeric, cost numeric)
    where nullif(trim(line.name), '') is null
      or line.qty is null or not (line.qty > 0 and line.qty < 'Infinity'::numeric)
      or line.unit_price is null or not (line.unit_price >= 0 and line.unit_price < 'Infinity'::numeric)
      or line.tax_rate is null or not (line.tax_rate between 0 and 100)
      or (line.cost is not null and not (line.cost >= 0 and line.cost < 'Infinity'::numeric))
  ) then
    raise exception 'Invalid quote item values' using errcode = '22023';
  end if;
  if target_quote is null then
    insert into public.team_quotes (workspace_id, no, contact_id, currency)
    values (target_workspace, trim(quote_no), customer, currency_code) returning id into saved_id;
  else
    update public.team_quotes set no = trim(quote_no), contact_id = customer,
      currency = currency_code, revision = revision + 1
    where workspace_id = target_workspace and id = target_quote
      and revision = expected_revision and status = 'draft'
    returning id into saved_id;
    if not found then
      raise exception 'Revision conflict or quote is no longer a draft' using errcode = '40001';
    end if;
    delete from public.team_quote_items where workspace_id = target_workspace and quote_id = saved_id;
  end if;
  insert into public.team_quote_items (workspace_id, quote_id, sku, name, qty, unit_price, tax_rate, cost, sort)
  select target_workspace, saved_id, nullif(trim(line.value->>'sku'), ''), trim(line.value->>'name'),
    (line.value->>'qty')::numeric, (line.value->>'unit_price')::numeric, (line.value->>'tax_rate')::numeric,
    (line.value->>'cost')::numeric, (line.ordinality - 1)::integer
  from jsonb_array_elements(items) with ordinality as line(value, ordinality);
  return saved_id;
end;
$$;

create function public.team_transition_quote(
  target_workspace uuid, target_quote uuid, expected_revision integer, next_status text, reason text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  previous_status text;
  saved_quote public.team_quotes;
  saved_items jsonb;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Quote write access denied' using errcode = '42501';
  end if;
  select status into previous_status from public.team_quotes
  where workspace_id = target_workspace and id = target_quote and revision = expected_revision for update;
  if not found then
    raise exception 'Revision conflict' using errcode = '40001';
  end if;
  if not coalesce(
    (previous_status = 'draft' and next_status = 'sent')
    or (previous_status = 'sent' and next_status in ('draft', 'won', 'lost', 'expired'))
    or (previous_status = 'expired' and next_status = 'sent'), false
  ) then
    raise exception 'Invalid quote status transition' using errcode = '22023';
  end if;
  if next_status = 'sent' then
    select jsonb_agg(to_jsonb(line) order by line.sort) into saved_items
    from public.team_quote_items line where workspace_id = target_workspace and quote_id = target_quote;
    if saved_items is null then
      raise exception 'Quote must have items' using errcode = '22023';
    end if;
  end if;

  update public.team_quotes set
    status = next_status,
    revision = revision + 1,
    sent_at = case when next_status = 'sent' then now() else sent_at end,
    closed_at = case when next_status in ('won', 'lost', 'expired') then now() else null end,
    close_reason = case when next_status in ('won', 'lost', 'expired') then trim(coalesce(reason, '')) else '' end
  where workspace_id = target_workspace and id = target_quote returning * into saved_quote;

  if next_status = 'sent' then
    insert into public.team_quote_versions (workspace_id, quote_id, version, snapshot_json, at)
    select target_workspace, target_quote, coalesce(max(version), 0) + 1,
      jsonb_build_object('quote', to_jsonb(saved_quote), 'items', saved_items), now()
    from public.team_quote_versions where workspace_id = target_workspace and quote_id = target_quote;
  end if;
end;
$$;

revoke all on function public.team_save_quote(uuid, uuid, integer, text, uuid, text, jsonb) from public, anon;
revoke all on function public.team_transition_quote(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.team_save_quote(uuid, uuid, integer, text, uuid, text, jsonb) to authenticated;
grant execute on function public.team_transition_quote(uuid, uuid, integer, text, text) to authenticated;
revoke update (no, contact_id, currency, fx_rate, fx_date, valid_until, note, revision)
  on public.team_quotes from authenticated;
