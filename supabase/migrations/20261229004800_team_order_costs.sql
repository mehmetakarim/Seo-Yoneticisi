-- Satılan ürünün alış fiyatı, sipariş alınırken IdeaSoft ürün kartından okunup saklanır.
-- Neden ayrı tablo: sipariş kalemleri her eşitlemede silinip yeniden yazılır; maliyet ise satış
-- anına en yakın değerle bir kez yazılıp korunmalıdır. Stoğu biten ürün ortak katalogdan (XML)
-- düşse de alış fiyatı burada kalır. Satırları yalnızca sunucu işlevi yazar; üyeler okur.
begin;

create table public.team_order_costs (
  workspace_id uuid not null,
  order_id bigint not null,
  sku text not null check (sku <> '' and length(sku) <= 255),
  product_id bigint,
  -- Ürün kartındaki alış fiyatı ve ürünün para birimi (KDV hariç).
  buying_price numeric not null check (buying_price > 0 and buying_price < 1e12),
  buying_currency text not null default '',
  -- Aynı andaki liste fiyatı: alış fiyatının yanlış birimde girilip girilmediğini anlamak için.
  list_price numeric,
  recorded_at timestamptz not null default now(),
  primary key (workspace_id, order_id, sku),
  foreign key (workspace_id, order_id) references public.team_orders(workspace_id, remote_id) on delete cascade
);

alter table public.team_order_costs enable row level security;
revoke all on public.team_order_costs from public, anon, authenticated;
grant select on public.team_order_costs to authenticated;
create policy read_order_costs on public.team_order_costs for select to authenticated
  using (team_private.can_access(workspace_id, false));

-- İlk yazılan değer korunur: sonraki eşitlemeler satış anındaki maliyeti bugünkü fiyatla ezmez.
create function public.team_record_order_costs(target_workspace uuid, payload jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  written integer := 0;
begin
  perform team_private.require_service_role();
  if target_workspace is null or payload is null or jsonb_typeof(payload) <> 'array'
    or jsonb_array_length(payload) > 2000 then
    raise exception 'Invalid order cost payload' using errcode = '22023';
  end if;
  insert into public.team_order_costs (
    workspace_id, order_id, sku, product_id, buying_price, buying_currency, list_price)
  select distinct on (r.order_id, r.sku) target_workspace, r.order_id, r.sku, r.product_id, r.buying_price,
    coalesce(r.buying_currency, ''), r.list_price
  from jsonb_to_recordset(payload) as r(
    order_id bigint, sku text, product_id bigint, buying_price numeric, buying_currency text, list_price numeric)
  where r.sku is not null and r.sku <> '' and length(r.sku) <= 255
    and r.buying_price > 0 and r.buying_price < 1e12
    and exists (select 1 from public.team_orders o where o.workspace_id = target_workspace and o.remote_id = r.order_id)
  on conflict (workspace_id, order_id, sku) do nothing;
  get diagnostics written = row_count;
  return written;
end;
$$;

revoke all on function public.team_record_order_costs(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.team_record_order_costs(uuid, jsonb) to service_role;

-- Alış fiyatı eksik ürünler Görevler'e iş olarak düşer: karar kaydı yeni iş türünü ('cost',
-- anahtarı stok kodu) kabul eder. İşlev aynı imzayla, yalnızca tür listesi genişletilerek
-- yeniden tanımlanır; yetkileri değişmez.
alter table public.team_today_decisions drop constraint team_today_decisions_kind_check;
alter table public.team_today_decisions add constraint team_today_decisions_kind_check
  check (kind in ('product', 'page', 'contact', 'query', 'cart', 'cost'));

create or replace function public.team_sync_today_decision(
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
  if operation_id is null or target_kind is null or target_kind not in ('product', 'page', 'contact', 'query', 'cart', 'cost')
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
    or (target_kind = 'contact' and target_reference !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$')
    or (target_kind = 'cart' and target_reference !~ '^(order|cart):.+$') then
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
  elsif decision = 'done' and target_kind = 'cart' then
    -- Terk edilen kayıtla ilgilenildi: bir daha Görevler'e düşmez.
    update public.team_abandoned a set handled_at = acted_at, handled_by = actor_id
    where a.workspace_id = target_workspace
      and a.kind = split_part(target_reference, ':', 1)
      and a.session_id = substr(target_reference, strpos(target_reference, ':') + 1);
    if not found then raise exception 'Abandoned record is missing' using errcode = 'PT409'; end if;
  end if;

  update team_private.today_decision_receipts r set result = saved
  where r.workspace_id = target_workspace and r.operation_id = team_sync_today_decision.operation_id;
  return saved;
end;
$$;

-- Eldeki siparişlerin maliyeti de alınsın: sonraki eşitleme son bir yılı yeniden okur.
update public.team_orders set remote_updated_at = null;

notify pgrst, 'reload schema';
commit;
