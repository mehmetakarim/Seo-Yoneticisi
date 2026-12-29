-- Site satış verisi: IdeaSoft siparişleri, terk edilen siparişler ve terk edilen sepetler.
-- Satışın tek gerçek kaynağı sipariştir; teklifler satış hattıdır ve siparişle sonradan eşleştirilir.
-- Satırları yalnızca team-ideasoft işlevi sunucu anahtarıyla (service_role) yazar; üyeler okur.
-- Ekip kararı alanları (counted, quote_id, handled_*) eşitlemede hiç ezilmez.
begin;

create table public.team_orders (
  workspace_id uuid not null references public.workspaces(id),
  remote_id bigint not null check (remote_id > 0),
  transaction_id text not null default '',
  status text not null default '',
  payment_status text not null default '',
  payment_type text not null default '',
  currency text not null default '',
  currency_rates jsonb,
  amount numeric,
  tax_amount numeric,
  coupon_discount numeric,
  promotion_discount numeric,
  shipping_amount numeric,
  general_amount numeric,
  final_amount numeric,
  customer_name text not null default '',
  customer_email text not null default '',
  customer_phone text not null default '',
  member_id bigint,
  member_group text not null default '',
  billing_name text not null default '',
  billing_tax_no text not null default '',
  billing_tax_office text not null default '',
  billing_city text not null default '',
  source text not null default '',
  item_count integer,
  ordered_at timestamptz,
  remote_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  -- Ekip kararı: null = kural karar verir, true/false = ekip "satış say / sayma" dedi.
  counted boolean,
  counted_by uuid,
  counted_at timestamptz,
  -- Eşleşen teklif (team_quotes.id); eşleştirme adımı doldurur.
  quote_id uuid,
  matched_by uuid,
  matched_at timestamptz,
  primary key (workspace_id, remote_id)
);
create index team_orders_recent on public.team_orders (workspace_id, ordered_at desc);
create index team_orders_quote on public.team_orders (workspace_id, quote_id) where quote_id is not null;

create table public.team_order_items (
  workspace_id uuid not null,
  order_id bigint not null,
  line integer not null check (line > 0),
  remote_id bigint,
  sku text not null default '',
  name text not null default '',
  qty numeric,
  unit_price numeric,
  currency text not null default '',
  tax_rate numeric,
  discount numeric,
  primary key (workspace_id, order_id, line),
  foreign key (workspace_id, order_id) references public.team_orders(workspace_id, remote_id) on delete cascade
);
create index team_order_items_sku on public.team_order_items (workspace_id, sku);

create table public.team_abandoned (
  workspace_id uuid not null references public.workspaces(id),
  -- 'order' = ödeme adımına gelip bırakan, 'cart' = sepette bırakan.
  kind text not null check (kind in ('order', 'cart')),
  session_id text not null check (session_id <> '' and length(session_id) <= 255),
  customer_name text not null default '',
  customer_email text not null default '',
  member_id bigint,
  amount numeric,
  cart_id bigint,
  items jsonb not null default '[]'::jsonb,
  mail_sent boolean,
  started_at timestamptz,
  remote_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  -- Ekip takibi: kim, ne zaman ilgilendi.
  handled_at timestamptz,
  handled_by uuid,
  primary key (workspace_id, kind, session_id)
);
create index team_abandoned_recent on public.team_abandoned (workspace_id, remote_updated_at desc);

alter table public.team_orders enable row level security;
alter table public.team_order_items enable row level security;
alter table public.team_abandoned enable row level security;
revoke all on public.team_orders, public.team_order_items, public.team_abandoned from public, anon, authenticated;
grant select on public.team_orders, public.team_order_items, public.team_abandoned to authenticated;
create policy read_orders on public.team_orders for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy read_order_items on public.team_order_items for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy read_abandoned on public.team_abandoned for select to authenticated
  using (team_private.can_access(workspace_id, false));

-- Bir sayfa (en çok 100 satır) satış verisini yazar. Aynı satır tekrar gelirse günceller.
-- Sipariş kalemleri yalnızca "items" bir dizi olarak geldiyse değiştirilir.
create function public.team_ingest_sales(target_workspace uuid, source text, payload jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  written integer := 0;
begin
  perform team_private.require_service_role();
  if target_workspace is null or source is null
    or source not in ('orders', 'abandoned_orders', 'abandoned_carts')
    or payload is null or jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) > 100 then
    raise exception 'Invalid sales payload' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspaces w where w.id = target_workspace) then
    raise exception 'Unknown workspace' using errcode = '22023';
  end if;

  if source = 'orders' then
    insert into public.team_orders as o (
      workspace_id, remote_id, transaction_id, status, payment_status, payment_type, currency, currency_rates,
      amount, tax_amount, coupon_discount, promotion_discount, shipping_amount, general_amount, final_amount,
      customer_name, customer_email, customer_phone, member_id, member_group,
      billing_name, billing_tax_no, billing_tax_office, billing_city, source, item_count,
      ordered_at, remote_updated_at, synced_at)
    select target_workspace, r.remote_id, coalesce(r.transaction_id, ''), coalesce(r.status, ''),
      coalesce(r.payment_status, ''), coalesce(r.payment_type, ''), coalesce(r.currency, ''), r.currency_rates,
      r.amount, r.tax_amount, r.coupon_discount, r.promotion_discount, r.shipping_amount, r.general_amount, r.final_amount,
      coalesce(r.customer_name, ''), coalesce(r.customer_email, ''), coalesce(r.customer_phone, ''), r.member_id,
      coalesce(r.member_group, ''), coalesce(r.billing_name, ''), coalesce(r.billing_tax_no, ''),
      coalesce(r.billing_tax_office, ''), coalesce(r.billing_city, ''), coalesce(r.source, ''), r.item_count,
      r.ordered_at, r.remote_updated_at, clock_timestamp()
    from jsonb_to_recordset(payload) as r(
      remote_id bigint, transaction_id text, status text, payment_status text, payment_type text, currency text,
      currency_rates jsonb, amount numeric, tax_amount numeric, coupon_discount numeric, promotion_discount numeric,
      shipping_amount numeric, general_amount numeric, final_amount numeric, customer_name text, customer_email text,
      customer_phone text, member_id bigint, member_group text, billing_name text, billing_tax_no text,
      billing_tax_office text, billing_city text, source text, item_count integer,
      ordered_at timestamptz, remote_updated_at timestamptz)
    on conflict (workspace_id, remote_id) do update set
      transaction_id = excluded.transaction_id, status = excluded.status, payment_status = excluded.payment_status,
      payment_type = excluded.payment_type, currency = excluded.currency, currency_rates = excluded.currency_rates,
      amount = excluded.amount, tax_amount = excluded.tax_amount, coupon_discount = excluded.coupon_discount,
      promotion_discount = excluded.promotion_discount, shipping_amount = excluded.shipping_amount,
      general_amount = excluded.general_amount, final_amount = excluded.final_amount,
      customer_name = excluded.customer_name, customer_email = excluded.customer_email,
      customer_phone = excluded.customer_phone, member_id = excluded.member_id, member_group = excluded.member_group,
      billing_name = excluded.billing_name, billing_tax_no = excluded.billing_tax_no,
      billing_tax_office = excluded.billing_tax_office, billing_city = excluded.billing_city,
      source = excluded.source, item_count = excluded.item_count, ordered_at = excluded.ordered_at,
      remote_updated_at = excluded.remote_updated_at, synced_at = excluded.synced_at;
    get diagnostics written = row_count;

    delete from public.team_order_items i
    using jsonb_to_recordset(payload) as r(remote_id bigint, items jsonb)
    where i.workspace_id = target_workspace and i.order_id = r.remote_id and jsonb_typeof(r.items) = 'array';

    insert into public.team_order_items (
      workspace_id, order_id, line, remote_id, sku, name, qty, unit_price, currency, tax_rate, discount)
    select target_workspace, r.remote_id, l.line::integer, it.remote_id, coalesce(it.sku, ''), coalesce(it.name, ''),
      it.qty, it.unit_price, coalesce(it.currency, ''), it.tax_rate, it.discount
    from jsonb_to_recordset(payload) as r(remote_id bigint, items jsonb)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end
    ) with ordinality as l(item, line)
    cross join lateral jsonb_to_record(l.item) as it(
      remote_id bigint, sku text, name text, qty numeric, unit_price numeric, currency text,
      tax_rate numeric, discount numeric);
  else
    insert into public.team_abandoned as a (
      workspace_id, kind, session_id, customer_name, customer_email, member_id, amount, cart_id, items,
      mail_sent, started_at, remote_updated_at, synced_at)
    select target_workspace, case when source = 'abandoned_orders' then 'order' else 'cart' end, r.session_id,
      coalesce(r.customer_name, ''), coalesce(r.customer_email, ''), r.member_id, r.amount, r.cart_id,
      case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end,
      r.mail_sent, r.started_at, r.remote_updated_at, clock_timestamp()
    from jsonb_to_recordset(payload) as r(
      session_id text, customer_name text, customer_email text, member_id bigint, amount numeric, cart_id bigint,
      items jsonb, mail_sent boolean, started_at timestamptz, remote_updated_at timestamptz)
    on conflict (workspace_id, kind, session_id) do update set
      customer_name = excluded.customer_name, customer_email = excluded.customer_email,
      member_id = excluded.member_id, amount = excluded.amount, cart_id = excluded.cart_id, items = excluded.items,
      mail_sent = excluded.mail_sent, started_at = excluded.started_at,
      remote_updated_at = excluded.remote_updated_at, synced_at = excluded.synced_at;
    get diagnostics written = row_count;
  end if;
  return written;
end;
$$;

revoke all on function public.team_ingest_sales(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.team_ingest_sales(uuid, text, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
